import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { catalog, changeStatus, createReservation, getSettings, markWindowReady, production, productSchema, recordPickupPayment, reservationByToken, saveDailyCapacity, saveProduct } from "@/lib/bakery";
import { db } from "@/lib/db";
import { dateInDb, pickupWindows, selectableDates } from "@/lib/domain";

describe.runIf(process.env.RUN_DB_TESTS === "true")("reservations with PostgreSQL", () => {
  const run = randomUUID();
  const ids: string[] = [];
  let date: string;
  let window: string;

  async function product(capacity: number) {
    const created = await db.product.create({ data: {
      slug: "test-" + randomUUID(), name: "Test loaf", description: "Test description", category: run,
      dailyCapacity: capacity, price: 9500,
    } });
    ids.push(created.id);
    return created.id;
  }

  function order(items: { productId: string; quantity: number; unitPrice?: number }[]) {
    return { key: randomUUID(), date, window, name: run, email: "private-fixture@example.test", phone: "", items };
  }

  beforeAll(async () => {
    const schedule = await getSettings();
    date = selectableDates(schedule)[0];
    window = pickupWindows(date, schedule)[0].id;
  });

  afterAll(async () => {
    await db.reservation.deleteMany({ where: { name: run } });
    await db.product.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  it("allows exactly one contender for the last unit and retries the winner idempotently", async () => {
    const productId = await product(1);
    const online = order([{ productId, quantity: 1 }]);
    const phone = { ...order([{ productId, quantity: 1 }]), email: "" };
    const results = await Promise.allSettled([createReservation(online, "ONLINE"), createReservation(phone, "PHONE")]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const winner = results[0].status === "fulfilled" ? 0 : 1;
    const result = results[winner];
    if (result.status !== "fulfilled") throw new Error("Missing winner");
    await expect(createReservation(winner === 0 ? online : phone, winner === 0 ? "ONLINE" : "PHONE")).resolves.toEqual(result.value);
    await expect(createReservation({ ...(winner === 0 ? online : phone), name: "Altered retry" },
      winner === 0 ? "ONLINE" : "PHONE")).rejects.toThrow("conflict");
    expect(await db.reservationItem.count({ where: { productId } })).toBe(1);
  });

  it("uses the date override for both channels and protects reservations when limits change", async () => {
    const productId = await product(4);
    const otherDate = selectableDates(await getSettings())[1];
    const available = async (dateToCheck: string) => (await catalog(dateToCheck)).find(row => row.id === productId)?.available;
    await saveDailyCapacity(date, productId, 2);
    expect(await available(date)).toBe(2);
    expect(await available(otherDate)).toBe(4);
    await saveDailyCapacity(otherDate, productId, 0);
    expect(await available(otherDate)).toBe(0);
    await saveDailyCapacity(otherDate, productId, null);
    await createReservation({ ...order([{ productId, quantity: 1 }]), email: "" }, "PHONE");
    await expect(createReservation(order([{ productId, quantity: 2 }]), "ONLINE")).rejects.toThrow("capacity");
    await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
    expect(await available(date)).toBe(0);
    await expect(saveDailyCapacity(date, productId, 1)).rejects.toThrow("capacity_below_reserved");

    const saved = await db.product.findUniqueOrThrow({ where: { id: productId } });
    await saveProduct(productId, productSchema.parse({ ...saved, dailyCapacity: 1, photo: "", photoAlt: "" }));
    await expect(saveDailyCapacity(date, productId, null)).rejects.toThrow("capacity_below_reserved");
    expect(await available(otherDate)).toBe(1);
    await saveProduct(productId, productSchema.parse({ ...saved, photo: "", photoAlt: "" }));
    await saveDailyCapacity(date, productId, null);
    expect(await available(date)).toBe(2);
  });

  it("keeps reservations within capacity when a new limit races a booking", async () => {
    const productId = await product(2);
    const results = await Promise.allSettled([
      saveDailyCapacity(date, productId, 1),
      createReservation(order([{ productId, quantity: 2 }]), "ONLINE"),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const plan = await production(date);
    const capacity = plan.capacity.find(row => row.id === productId);
    expect(capacity).toBeDefined();
    expect(capacity!.reserved).toBeLessThanOrEqual(capacity!.override ?? capacity!.defaultCapacity);
  });

  it("rejects a multi-item failure atomically and snapshots name and price", async () => {
    const first = await product(8);
    const second = await product(1);
    await expect(createReservation(order([{ productId: first, quantity: 2 }, { productId: second, quantity: 2 }]), "ONLINE"))
      .rejects.toThrow("capacity");
    expect(await db.reservationItem.count({ where: { productId: first } })).toBe(0);
    await expect(createReservation({ ...order([{ productId: first, quantity: 1 }]), window: "00:00–01:00" }, "ONLINE")).rejects.toThrow("window");
    await expect(createReservation(order([{ productId: first, quantity: 2, unitPrice: 1 }]), "ONLINE")).rejects.toThrow("validation");
    const { token } = await createReservation(order([{ productId: first, quantity: 8 }]), "ONLINE");
    const changed = await db.product.update({ where: { id: first }, data: { price: 12000, name: "New loaf" } });
    expect((await reservationByToken(token))?.items[0]).toMatchObject({ unitPrice: 9500, productName: "Test loaf", quantity: 8 });
    await expect(saveProduct(first, productSchema.parse({ ...changed, dailyCapacity: 7, photo: "", photoAlt: "" }))).rejects.toThrow("capacity");
  });

  it("releases capacity only for early cancellations and retains late cancellations and pickups", async () => {
    const productId = await product(9);
    const first = await createReservation(order([{ productId, quantity: 2 }]), "ONLINE");
    const second = await createReservation(order([{ productId, quantity: 3 }]), "ONLINE");
    const third = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
    const fourth = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
    const late = (await reservationByToken(second.token))!;
    const collected = (await reservationByToken(third.token))!;
    const noShow = (await reservationByToken(fourth.token))!;
    await changeStatus({ id: "", token: first.token, target: "CANCELLED", allowLate: false });
    await db.reservation.update({ where: { id: late.id }, data: { cutoffAt: new Date(0) } });
    await expect(changeStatus({ id: "", token: second.token, target: "CANCELLED", allowLate: false })).rejects.toThrow("cutoff");
    await changeStatus({ id: late.id, target: "CANCELLED", allowLate: true });
    await changeStatus({ id: collected.id, target: "READY", allowLate: false });
    await changeStatus({ id: collected.id, target: "COLLECTED", allowLate: false, markPaid: true });
    await expect(changeStatus({ id: noShow.id, target: "NO_SHOW", allowLate: false })).rejects.toThrow("status");
    await db.reservation.update({ where: { id: noShow.id }, data: { pickupEndsAt: new Date(0) } });
    await changeStatus({ id: noShow.id, target: "NO_SHOW", allowLate: false });
    expect((await catalog(date)).find(row => row.id === productId)?.available).toBe(4);
    const plan = await production(date);
    expect(plan.rows.find(row => row.id === productId)?.total).toBe(5);
    expect(plan.deadlines.find(deadline => deadline.time === window.split("–")[0])?.quantities.get(productId)).toBe(5);
    expect((await reservationByToken(third.token))?.paymentStatus).toBe("PAID");
    expect(await db.reservation.count({ where: { pickupDate: dateInDb(date), name: run } })).toBeGreaterThan(0);
  });

  it("keeps contact details out of reservation logs", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const productId = await product(1);
      const { token } = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
      const logs = JSON.stringify(spy.mock.calls);
      expect(logs).toContain("reservation.created");
      expect(logs).not.toContain(run);
      expect(logs).not.toContain("private-fixture");
      expect(logs).not.toContain(token);
    } finally { spy.mockRestore(); }
  });

  it("prepares only the selected pickup window and records payment after handoff", async () => {
    const settings = await getSettings();
    const dateForBulk = selectableDates(settings).at(-1)!;
    const [early, later] = pickupWindows(dateForBulk, settings);
    const productId = await product(10);
    const items = [{ productId, quantity: 1 }];
    const first = await createReservation({ ...order(items), date: dateForBulk, window: early.id }, "ONLINE");
    const second = await createReservation({ ...order(items), date: dateForBulk, window: later.id }, "ONLINE");
    await markWindowReady(dateForBulk, early.start, early.end);
    const ready = (await reservationByToken(first.token))!;
    expect(ready.status).toBe("READY");
    expect((await reservationByToken(second.token))?.status).toBe("CONFIRMED");
    await expect(recordPickupPayment(ready.id)).rejects.toThrow("status");
    await changeStatus({ id: ready.id, target: "COLLECTED", allowLate: false });
    expect((await reservationByToken(first.token))?.paymentStatus).toBe("UNPAID");
    await recordPickupPayment(ready.id);
    await recordPickupPayment(ready.id);
    expect((await reservationByToken(first.token))?.paymentStatus).toBe("PAID");
  });
});
