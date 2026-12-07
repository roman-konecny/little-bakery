import Stripe from "stripe";
import { db } from "./db";
import { DomainError } from "./domain";
import { log } from "./observability";
import { stripeTestKey } from "./stripe-config";

export function stripeClient() {
  const key = stripeTestKey();
  if (!key) throw new DomainError("stripe_config");
  return new Stripe(key, { timeout: 6000, maxNetworkRetries: 1, telemetry: false });
}

export async function expireCheckout(sessionId: string) {
  await stripeClient().checkout.sessions.expire(sessionId, {}, { idempotencyKey: "expire-" + sessionId });
}

export async function reconcileRefund(id: string) {
  const payment = await db.checkoutPayment.findUnique({ where: { id } });
  if (!payment || payment.status !== "REFUND_PENDING" || !payment.intentId) return;
  if (payment.provider === "DEMO") {
    await db.checkoutPayment.updateMany({
      where: { id, status: "REFUND_PENDING" },
      data: { refundId: "demo_refund_" + id, status: "REFUNDED" },
    });
    log("payment.demo_refund", { outcome: "simulated" });
    return;
  }
  const stripe = stripeClient();
  const refund = payment.refundId ? await stripe.refunds.retrieve(payment.refundId) :
    await stripe.refunds.create({ payment_intent: payment.intentId }, { idempotencyKey: "bakery-refund-" + payment.id });
  if (refund.payment_intent !== payment.intentId) throw new DomainError("stripe_unavailable");
  const completed = refund.status === "succeeded";
  await db.checkoutPayment.updateMany({
    where: { id, status: "REFUND_PENDING" },
    data: { refundId: refund.id, ...(completed ? { status: "REFUNDED" } : {}) },
  });
  log("payment.refund", { outcome: completed ? "refunded" : refund.status === "failed" ? "failed" : "pending" });
}
