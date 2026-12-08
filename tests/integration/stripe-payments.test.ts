import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { catalog, changeStatus, createReservation, getSettings, production, reservationByToken, saveDailyCapacity, saveWalkInPlan } from "@/lib/bakery";
import { setCapability } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { pickupWindows, selectableDates } from "@/lib/domain";
import { loyaltyBalance } from "@/lib/loyalty";
import { applyStripeEvent, hostedCheckout } from "@/lib/payments";
import { expireCheckout, reconcileRefund, stripeClient } from "@/lib/stripe";

vi.mock("@/lib/stripe", () => ({
  expireCheckout: vi.fn(async () => {}),
  reconcileRefund: vi.fn(async () => {}),
  stripeClient: vi.fn(),
}));

describe.runIf(process.env.RUN_DB_TESTS === "true")("Stripe booking lifecycle with PostgreSQL", () => {
  const marker = "Payment fixture " + randomUUID();
  const products: string[] = [];
  let date: string;
  let window: string;
  let initialOptIn: boolean;

  beforeAll(async () => {
    vi.stubEnv("RELEASE_STRIPE_PAYMENTS", "true");
    vi.stubEnv("STRIPE_DEMO_MODE", "false");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_disposable_fixture");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_disposable_fixture");
    initialOptIn = (await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } })).stripePaymentsEnabled;
    await setCapability("stripe", true);
    const settings = await getSettings();
    date = selectableDates(settings).at(-1)!;
    window = pickupWindows(date, settings)[0].id;
  });

  afterAll(async () => {
    await db.bakerySettings.update({ where: { id: 1 }, data: { stripePaymentsEnabled: initialOptIn } });
    await db.reservation.deleteMany({ where: { name: marker } });
    await db.product.deleteMany({ where: { id: { in: products } } });
    vi.unstubAllEnvs();
    await db.$disconnect();
  });

  async function fixture() {
    const product = await db.product.create({ data: {
      slug: "payment-fixture-" + randomUUID(), name: "Test loaf", description: "Test description",
      category: marker, dailyCapacity: 1, price: 9500,
    } });
    products.push(product.id);
    return {
      product,
      order: { key: randomUUID(), window, date, name: marker, email: "private-payment@example.test", phone: "+420 123 456 789",
        items: [{ productId: product.id, quantity: 1 }] },
    };
  }

  function stripeEvent(paymentId: string, sessionId: string, intentId: string, expired = false) {
    return {
      id: "evt_" + randomUUID().replaceAll("-", ""), livemode: false,
      type: expired ? "checkout.session.expired" : "checkout.session.completed",
      data: { object: {
        id: sessionId, object: "checkout.session", livemode: false, mode: "payment", client_reference_id: paymentId,
        status: expired ? "expired" : "complete", payment_status: expired ? "unpaid" : "paid",
        payment_intent: expired ? null : intentId, amount_total: 9500, currency: "czk",
      } },
    } as Stripe.Event;
  }

  it("holds the last unit atomically, prices from the DB, and confirms once after a matching event", async () => {
    const { product, order } = await fixture();
    const [guest, retry] = await Promise.all([
      createReservation(order, "ONLINE", { stripe: true }),
      createReservation(order, "ONLINE", { stripe: true }),
    ]);
    expect(guest).toEqual(retry);
    const held = (await reservationByToken(guest.token))!;
    const payment = held.checkoutPayment!;
    expect(held.status).toBe("PENDING_PAYMENT");
    expect((await production(date)).rows.find(row => row.id === product.id)).toMatchObject({ reserved: 0, held: 1, total: 0, remaining: 0 });
    await expect(createReservation({ ...order, key: randomUUID() }, "PHONE")).rejects.toThrow("capacity");
    await expect(saveDailyCapacity(date, product.id, 0)).rejects.toThrow("capacity_below_reserved");
    await expect(saveWalkInPlan(date, product.id, 1)).rejects.toThrow("capacity_below_plan");

    const sessionId = "cs_test_booked" + randomUUID().replaceAll("-", "");
    const session = { id: sessionId, livemode: false, status: "open", url: "https://checkout.stripe.com/c/pay/" + sessionId,
      client_reference_id: payment.id, amount_total: 9500, currency: "czk" };
    const create = vi.fn(async () => session);
    const retrieve = vi.fn(async () => session);
    vi.mocked(stripeClient).mockReturnValue({ checkout: { sessions: { create, retrieve } } } as unknown as Stripe);
    await expect(hostedCheckout(guest.token)).resolves.toEqual({ id: payment.id, url: session.url });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      line_items: [{ quantity: 1, price_data: { unit_amount: 9500, currency: "czk", product_data: { name: product.name } } }],
      allowed_payment_method_types: ["card"],
    }), { idempotencyKey: "bakery-checkout-" + payment.id });
    expect(JSON.stringify(create.mock.calls)).not.toContain(guest.token);
    expect(JSON.stringify(create.mock.calls)).not.toContain(order.email);
    await hostedCheckout(guest.token);
    expect(create).toHaveBeenCalledTimes(1);
    expect(retrieve).toHaveBeenCalledWith(sessionId);

    await setCapability("stripe", false);
    try {
      await applyStripeEvent(stripeEvent(payment.id, "cs_test_other", "pi_other"));
      expect((await reservationByToken(guest.token))?.status).toBe("PENDING_PAYMENT");
      const event = stripeEvent(payment.id, sessionId, "pi_" + randomUUID().replaceAll("-", ""));
      await Promise.all([applyStripeEvent(event), applyStripeEvent(event)]);
      await applyStripeEvent(stripeEvent(payment.id, sessionId, "pi_other", true));
      expect((await reservationByToken(guest.token))).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID",
        checkoutPayment: { status: "PAID" } });
      expect((await production(date)).rows.find(row => row.id === product.id)).toMatchObject({ reserved: 1, held: 0, total: 1 });
      await changeStatus({ id: "", token: guest.token, target: "CANCELLED", allowLate: false });
      expect(reconcileRefund).toHaveBeenCalledWith(payment.id);
      expect(await reservationByToken(guest.token)).toMatchObject({ status: "CANCELLED", checkoutPayment: { status: "REFUND_PENDING" } });
      const other = await fixture();
      await expect(createReservation(other.order, "ONLINE", { stripe: true })).rejects.toThrow("stripe_unavailable");
    } finally {
      await setCapability("stripe", true);
    }
  });

  it("releases expired stock and refunds late payment without displacing the new reservation", async () => {
    const { product, order } = await fixture();
    const { token } = await createReservation(order, "ONLINE", { stripe: true });
    const payment = (await reservationByToken(token))!.checkoutPayment!;
    await db.checkoutPayment.update({ where: { id: payment.id }, data: { expiresAt: new Date(0) } });
    expect((await catalog(date)).find(row => row.id === product.id)?.available).toBe(1);
    const other = await createReservation({ ...order, key: randomUUID() }, "ONLINE");
    await applyStripeEvent(stripeEvent(payment.id, "cs_test_late", "pi_late"));
    expect(await reservationByToken(token)).toMatchObject({ status: "CANCELLED", paymentStatus: "UNPAID",
      checkoutPayment: { status: "REFUND_PENDING" } });
    expect(await reservationByToken(other.token)).toMatchObject({ status: "CONFIRMED" });
    expect(reconcileRefund).toHaveBeenCalledWith(payment.id);
  });

  it("releases capacity immediately on cancellation and rejects a later payment", async () => {
    const { product, order } = await fixture();
    const { token } = await createReservation(order, "ONLINE", { stripe: true });
    const payment = (await reservationByToken(token))!.checkoutPayment!;
    await db.checkoutPayment.update({ where: { id: payment.id }, data: { sessionId: "cs_test_canceled" } });
    await changeStatus({ id: "", token, target: "CANCELLED", allowLate: false });
    expect(expireCheckout).toHaveBeenCalledWith("cs_test_canceled");
    expect((await catalog(date)).find(row => row.id === product.id)?.available).toBe(1);
    await applyStripeEvent(stripeEvent(payment.id, "cs_test_canceled", "pi_canceled"));
    expect(await reservationByToken(token)).toMatchObject({ status: "CANCELLED", checkoutPayment: { status: "REFUND_PENDING" } });
  });

  it("charges only the paid units and releases the reward when its hold expires", async () => {
    const saved = await db.bakerySettings.findUniqueOrThrow({
      where: { id: 1 }, select: { customerAccountsEnabled: true, loyaltyEnabled: true },
    });
    const customer = await db.customer.create({ data: {
      name: marker, email: randomUUID() + "@example.test", passwordHash: "fixture",
    } });
    try {
      vi.stubEnv("RELEASE_CUSTOMER_ACCOUNTS", "true");
      vi.stubEnv("RELEASE_LOYALTY_CARDS", "true");
      await setCapability("accounts", true);
      await setCapability("loyalty", true);
      const { product, order } = await fixture();
      await db.product.update({ where: { id: product.id }, data: { category: "Chléb", dailyCapacity: 30 } });
      const owner = { customerId: customer.id };
      const earned = await createReservation({ ...order, items: [{ productId: product.id, quantity: 10 }] }, "ONLINE", owner);
      const bakeryOrder = (await reservationByToken(earned.token))!;
      await changeStatus({ id: bakeryOrder.id, target: "READY", allowLate: false });
      await changeStatus({ id: bakeryOrder.id, target: "COLLECTED", allowLate: false, markPaid: true });

      const { token } = await createReservation({
        ...order, key: randomUUID(), items: [{ productId: product.id, quantity: 2 }],
      }, "ONLINE", { ...owner, stripe: true, rewardProductId: product.id });
      const held = (await reservationByToken(token))!;
      const payment = held.checkoutPayment!;
      expect(payment.amount).toBe(9500);
      expect(await loyaltyBalance(db, customer.id)).toBe(0);
      const sessionId = "cs_test_reward" + randomUUID().replaceAll("-", "");
      const create = vi.fn(async () => ({
        id: sessionId, livemode: false, status: "open", url: "https://checkout.stripe.com/c/pay/" + sessionId,
        client_reference_id: payment.id, amount_total: 9500, currency: "czk",
      }));
      vi.mocked(stripeClient).mockReturnValue({ checkout: { sessions: { create } } } as unknown as Stripe);
      await hostedCheckout(token);
      expect(create).toHaveBeenCalledWith(expect.objectContaining({
        line_items: [{ quantity: 1, price_data: { unit_amount: 9500, currency: "czk", product_data: { name: product.name } } }],
      }), expect.anything());
      await db.checkoutPayment.update({ where: { id: payment.id }, data: { expiresAt: new Date(0) } });
      expect(await loyaltyBalance(db, customer.id)).toBe(10);
    } finally {
      await db.reservation.deleteMany({ where: { customerId: customer.id } });
      await db.customer.delete({ where: { id: customer.id } });
      await db.bakerySettings.update({ where: { id: 1 }, data: saved });
    }
  });
});
