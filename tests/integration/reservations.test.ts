import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { catalog, changeStatus, createReservation, getSettings, markWindowReady, production, productSchema, recordPickupPayment, reservationByToken, saveClosing, saveDailyCapacity, saveProduct, saveWalkInPlan } from "@/lib/bakery";
import { getCapabilities, setCapability } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { addDays, dateInDb, localDate, pickupWindows, selectableDates } from "@/lib/domain";
import { fillRecurring, setRecurringStatus, skipRecurringDate, startRecurring } from "@/lib/recurring";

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
    return { key: randomUUID(), date, window, name: run, email: "private-fixture@example.test", phone: "+420 123 456 789", items };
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
    await expect(createReservation({ ...order([{ productId: first, quantity: 1 }]), phone: "" }, "ONLINE"))
      .rejects.toThrow("validation");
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
      const productId = await product(3);
      const { token } = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
      await changeStatus({ id: "", token, target: "CANCELLED", allowLate: false });
      const collected = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
      await changeStatus({ id: "", token: collected.token, target: "READY", allowLate: false });
      await changeStatus({ id: "", token: collected.token, target: "COLLECTED", allowLate: false, markPaid: true });
      const missed = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
      const reservation = (await reservationByToken(missed.token))!;
      await db.reservation.update({ where: { id: reservation.id }, data: { pickupEndsAt: new Date(0) } });
      await changeStatus({ id: reservation.id, target: "NO_SHOW", allowLate: false });
      const logs = JSON.stringify(spy.mock.calls);
      for (const event of ["reservation.created", "reservation.cancelled", "reservation.collected", "reservation.no_show"]) {
        expect(logs).toContain(event);
      }
      expect(logs).not.toContain(run);
      expect(logs).not.toContain("private-fixture");
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(reservation.id);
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

  it("uses one capacity budget for the counter and reservations and values them separately", async () => {
    const productId = await product(5);
    const before = await production(date);
    await createReservation(order([{ productId, quantity: 2 }]), "ONLINE");
    await db.product.update({ where: { id: productId }, data: { price: 10000 } });
    await saveWalkInPlan(date, productId, 2);
    const view = await production(date);
    expect(view.rows.find(row => row.id === productId)).toMatchObject({ reserved: 2, walkIn: 2, total: 4, remaining: 1 });
    expect(view.reservationValue - before.reservationValue).toBe(19000);
    expect(view.walkInValue - before.walkInValue).toBe(20000);
    expect((await catalog(date)).find(row => row.id === productId)?.available).toBe(1);
    await expect(saveDailyCapacity(date, productId, 3)).rejects.toThrow("capacity_below_plan");
    await expect(saveWalkInPlan(date, productId, 4)).rejects.toThrow("capacity_below_plan");
    const outcomes = await Promise.allSettled([
      saveWalkInPlan(date, productId, 3), createReservation(order([{ productId, quantity: 1 }]), "PHONE"),
    ]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await production(date)).rows.find(row => row.id === productId)).toMatchObject({ total: 5, remaining: 0 });
  });

  it("reconciles daily close with collected units, fails atomically and gates weekday advice", async () => {
    const productId = await product(10);
    const other = await product(10);
    const recordedDate = addDays(date, -28);
    const receipt = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
    const reservation = (await reservationByToken(receipt.token))!;
    await db.reservation.update({
      where: { id: reservation.id },
      data: { pickupDate: dateInDb(recordedDate), pickupEndsAt: new Date(0), cutoffAt: new Date(0) },
    });
    const close = { productId, actualProduced: 5, walkInSold: 3, unsold: 1 };
    await expect(saveClosing(recordedDate, [close])).rejects.toThrow("closing_pending");
    await changeStatus({ id: reservation.id, target: "READY", allowLate: false });
    await changeStatus({ id: reservation.id, target: "COLLECTED", allowLate: false });
    await expect(saveClosing(recordedDate, [close, { ...close, productId: other }])).rejects.toThrow("closing_balance");
    expect(await db.dailyProduction.count({ where: { productId } })).toBe(0);
    await saveClosing(recordedDate, [close]);
    await saveClosing(addDays(date, -35), [{ productId, actualProduced: 7, walkInSold: 6, unsold: 1 }]);
    await saveClosing(addDays(date, -42), [{ productId, actualProduced: 10, walkInSold: 9, unsold: 1 }]);
    await saveClosing(addDays(date, -49), [{ productId, actualProduced: 2, walkInSold: 2, unsold: 0 }]);
    const settings = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
    try {
      vi.stubEnv("RELEASE_DEMAND_RECOMMENDATIONS", "false");
      await expect(setCapability("recommendations", true)).rejects.toThrow("missing");
      expect((await production(date)).recommendations).toBeNull();
      vi.stubEnv("RELEASE_DEMAND_RECOMMENDATIONS", "true");
      await setCapability("recommendations", true);
      expect((await production(date)).recommendations?.get(productId)).toMatchObject({ quantity: 6, comparable: 3, soldOut: 1 });
      expect((await production(date)).rows.find(row => row.id === productId)?.walkIn).toBe(0);
      expect((await production(recordedDate)).rows.find(row => row.id === productId)?.actual).toMatchObject(close);
    } finally {
      await db.bakerySettings.update({ where: { id: 1 }, data: { recommendationsEnabled: settings.recommendationsEnabled } });
      vi.unstubAllEnvs();
    }
  });

  it("gates recurring changes, reports capacity conflicts and preserves booked occurrences on disable", async () => {
    const productId = await product(2);
    const receipt = await createReservation(order([{ productId, quantity: 1 }]), "ONLINE");
    const origin = (await reservationByToken(receipt.token))!;
    const next = addDays(date, 7);
    const settings = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
    let recurringId: string | undefined;
    try {
      vi.stubEnv("RELEASE_RECURRING", "false");
      await expect(startRecurring(origin.id)).rejects.toThrow("missing");
      vi.stubEnv("RELEASE_RECURRING", "true");
      await setCapability("recurring", false);
      expect((await getCapabilities()).recurring).toBe(false);
      await expect(startRecurring(origin.id)).rejects.toThrow("missing");
      await setCapability("recurring", true);
      await startRecurring(origin.id);
      await startRecurring(origin.id);
      recurringId = (await db.recurringSchedule.findUniqueOrThrow({ where: { originReservationId: origin.id } })).id;
      const profile = await getSettings();
      if (addDays(date, 14) <= addDays(localDate(), profile.horizonDays)) await skipRecurringDate(recurringId, addDays(date, 14));
      await saveWalkInPlan(next, productId, 2);
      expect(await fillRecurring(recurringId)).toMatchObject({ count: 0, conflicts: [next] });
      await setRecurringStatus(recurringId, "PAUSED");
      await expect(fillRecurring(recurringId)).rejects.toThrow("status");
      await setRecurringStatus(recurringId, "ACTIVE");
      await saveWalkInPlan(next, productId, 0);
      const filled = await Promise.all([fillRecurring(recurringId), fillRecurring(recurringId)]);
      expect(filled.map(result => result.count).sort()).toEqual([0, 1]);
      const booked = await db.reservation.findFirstOrThrow({ where: { recurringScheduleId: recurringId } });
      expect(booked).toMatchObject({ source: "RECURRING", pickupDate: dateInDb(next), paymentStatus: "UNPAID" });
      await expect(skipRecurringDate(recurringId, next)).rejects.toThrow("conflict");
      await setCapability("recurring", false);
      await expect(fillRecurring(recurringId)).rejects.toThrow("missing");
      await changeStatus({ id: booked.id, target: "READY", allowLate: false });
      await changeStatus({ id: booked.id, target: "COLLECTED", allowLate: false, markPaid: true });
      expect(await db.reservation.count({ where: { recurringScheduleId: recurringId, status: "COLLECTED" } })).toBe(1);
    } finally {
      await db.bakerySettings.update({ where: { id: 1 }, data: { recurringEnabled: settings.recurringEnabled } });
      vi.unstubAllEnvs();
      if (recurringId) {
        await db.reservation.deleteMany({ where: { recurringScheduleId: recurringId } });
        await db.recurringSchedule.delete({ where: { id: recurringId } });
      }
    }
  });
});
