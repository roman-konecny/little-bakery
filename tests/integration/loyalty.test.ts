import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { catalog, changeStatus, createReservation, getSettings, recordPickupPayment, reservationByToken } from "@/lib/bakery";
import { setCapability } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { pickupWindows, selectableDates } from "@/lib/domain";
import { loyaltyBalance } from "@/lib/loyalty";
import { orderTotal } from "@/lib/order-totals";

describe.runIf(process.env.RUN_DB_TESTS === "true")("bread loyalty cards", () => {
  const marker = randomUUID();
  const customerIds: string[] = [];
  let date: string;
  let window: string;
  let breadId: string;
  let savedSettings: { customerAccountsEnabled: boolean; loyaltyEnabled: boolean };

  beforeAll(async () => {
    vi.stubEnv("RELEASE_CUSTOMER_ACCOUNTS", "true");
    vi.stubEnv("RELEASE_LOYALTY_CARDS", "true");
    savedSettings = await db.bakerySettings.findUniqueOrThrow({
      where: { id: 1 }, select: { customerAccountsEnabled: true, loyaltyEnabled: true },
    });
    await setCapability("accounts", true);
    await setCapability("loyalty", true);
    const settings = await getSettings();
    date = selectableDates(settings).at(-1)!;
    window = pickupWindows(date, settings)[0].id;
    breadId = (await db.product.create({ data: {
      slug: "loyalty-fixture-" + marker, name: "Test loaf", description: "Test loaf description",
      category: "Chléb", dailyCapacity: 60, price: 9500,
    } })).id;
  });

  afterAll(async () => {
    await db.reservation.deleteMany({ where: { name: marker } });
    await db.customer.deleteMany({ where: { id: { in: customerIds } } });
    await db.product.deleteMany({ where: { id: breadId } });
    await db.bakerySettings.update({ where: { id: 1 }, data: savedSettings });
    vi.unstubAllEnvs();
    await db.$disconnect();
  });

  async function createCustomer() {
    const customer = await db.customer.create({ data: {
      name: marker, email: randomUUID() + "@example.test", passwordHash: "fixture",
    } });
    customerIds.push(customer.id);
    return customer;
  }

  function order(email: string, quantity = 1) {
    return { key: randomUUID(), date, window, name: marker, email, phone: "+420 123 456 789",
      items: [{ productId: breadId, quantity }] };
  }

  it("counts paid and collected units once, restores a cancelled reward, and awards no stamp on a free unit", async () => {
    const customer = await createCustomer();
    const options = { customerId: customer.id };
    const { token } = await createReservation(order(customer.email, 10), "ONLINE", options);
    const paid = (await reservationByToken(token))!;
    expect(await loyaltyBalance(db, customer.id)).toBe(0);
    await changeStatus({ id: paid.id, target: "READY", allowLate: false });
    await changeStatus({ id: paid.id, target: "COLLECTED", allowLate: false });
    expect(await loyaltyBalance(db, customer.id)).toBe(0);
    await recordPickupPayment(paid.id);
    await recordPickupPayment(paid.id);
    expect(await loyaltyBalance(db, customer.id)).toBe(10);

    await expect(createReservation(order(customer.email), "ONLINE", { rewardProductId: breadId })).rejects.toThrow("loyalty_reward");
    const available = (await catalog(date)).find(product => product.id === breadId)!.available;
    const rewardOptions = { ...options, rewardProductId: breadId };
    const rewardInput = order(customer.email, 2);
    const reward = await createReservation(rewardInput, "ONLINE", rewardOptions);
    expect(await createReservation(rewardInput, "ONLINE", rewardOptions)).toEqual(reward);
    const reserved = (await reservationByToken(reward.token))!;
    expect(reserved.items[0]).toMatchObject({ quantity: 2, freeQuantity: 1, unitPrice: 9500, loyaltyEligible: true });
    expect(orderTotal(reserved.items)).toBe(9500);
    expect((await catalog(date)).find(product => product.id === breadId)?.available).toBe(available - 2);
    expect(await loyaltyBalance(db, customer.id)).toBe(0);
    await changeStatus({ id: reserved.id, target: "CANCELLED", allowLate: false });
    expect(await loyaltyBalance(db, customer.id)).toBe(10);

    const free = await createReservation(order(customer.email), "ONLINE", rewardOptions);
    const freeOrder = (await reservationByToken(free.token))!;
    expect(orderTotal(freeOrder.items)).toBe(0);
    await changeStatus({ id: freeOrder.id, target: "READY", allowLate: false });
    await changeStatus({ id: freeOrder.id, target: "COLLECTED", allowLate: false, markPaid: true });
    expect(await loyaltyBalance(db, customer.id)).toBe(0);
  });

  it("guards the flag and lets two concurrent checkouts spend the last reward only once", async () => {
    const customer = await createCustomer();
    const { token } = await createReservation(order(customer.email, 10), "ONLINE", { customerId: customer.id });
    const paid = (await reservationByToken(token))!;
    await changeStatus({ id: paid.id, target: "READY", allowLate: false });
    await changeStatus({ id: paid.id, target: "COLLECTED", allowLate: false, markPaid: true });
    const options = { customerId: customer.id, rewardProductId: breadId };
    await setCapability("loyalty", false);
    try {
      await expect(createReservation(order(customer.email), "ONLINE", options)).rejects.toThrow("loyalty_reward");
      expect(await loyaltyBalance(db, customer.id)).toBe(10);
    } finally { await setCapability("loyalty", true); }
    const results = await Promise.allSettled([
      createReservation(order(customer.email), "ONLINE", options),
      createReservation(order(customer.email), "ONLINE", options),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await loyaltyBalance(db, customer.id)).toBe(0);
  });
});
