import type { CheckoutPaymentProvider } from "@prisma/client";
import type Stripe from "stripe";
import { checkoutCapacityFits, getSettings, logBooking, reservationByToken } from "./bakery";
import { getCapabilities } from "./capabilities";
import { db } from "./db";
import { cutoffFor, DomainError, fromDbDate } from "./domain";
import { loyaltyBalance } from "./loyalty";
import { stampsPerReward } from "./loyalty-rules";
import { log } from "./observability";
import { paidQuantity } from "./order-totals";
import { siteUrl } from "./seo";
import { demoCheckoutEnabled, minimumCheckoutHoldMs, stripeWebhookSecret } from "./stripe-config";
import { expireCheckout, reconcileRefund, stripeClient } from "./stripe";
import { transaction } from "./transaction";

export const paymentIdPattern = /^[a-z0-9]{20,35}$/;
const sessionIdPattern = /^cs_test_[a-zA-Z0-9]+$/;
export const paymentReturnPath = "/checkout/payment";
export const paymentCookieName = (id: string) => "bakery-payment-" + id;

export async function hostedCheckout(token: string) {
  const reservation = await reservationByToken(token);
  const payment = reservation?.checkoutPayment;
  if (!reservation || !payment) throw new DomainError("missing");
  if (reservation.status !== "PENDING_PAYMENT" || payment.expiresAt <= new Date()) {
    throw new DomainError("stripe_expired");
  }
  if (payment.provider === "DEMO") {
    if (!demoCheckoutEnabled()) throw new DomainError("stripe_unavailable");
    return { url: paymentReturnPath + "/" + payment.id + "/demo", id: payment.id };
  }
  const stripe = stripeClient();
  const returnUrl = new URL(paymentReturnPath + "/" + payment.id, siteUrl);
  let session: Stripe.Checkout.Session;
  try {
    if (payment.sessionId) {
      session = await stripe.checkout.sessions.retrieve(payment.sessionId);
    } else {
      if (!(await getCapabilities()).stripe) throw new DomainError("stripe_unavailable");
      if (payment.expiresAt.getTime() - Date.now() < minimumCheckoutHoldMs) throw new DomainError("stripe_expired");
      session = await stripe.checkout.sessions.create({
        mode: "payment",
        locale: "cs",
        allowed_payment_method_types: ["card"],
        adaptive_pricing: { enabled: false },
        expires_at: Math.floor(payment.expiresAt.getTime() / 1000),
        success_url: returnUrl.href,
        cancel_url: returnUrl.href,
        client_reference_id: payment.id,
        line_items: reservation.items.filter(item => item.unitPrice > 0 && paidQuantity(item) > 0)
          .sort((a, b) => a.productId.localeCompare(b.productId)).map(item => ({
          quantity: paidQuantity(item), price_data: {
            unit_amount: item.unitPrice, currency: "czk", product_data: { name: item.productName },
          },
        })),
      }, { idempotencyKey: "bakery-checkout-" + payment.id });
    }
  } catch (error) {
    if (error instanceof DomainError) throw error;
    log("payment.checkout_unavailable", { outcome: "provider_error" }, "warn");
    throw new DomainError("stripe_unavailable");
  }
  if (session.livemode || !sessionIdPattern.test(session.id) ||
      session.client_reference_id !== payment.id || session.amount_total !== payment.amount || session.currency !== "czk") {
    throw new DomainError("stripe_unavailable");
  }
  if (!payment.sessionId) {
    const stored = await db.checkoutPayment.updateMany({
      where: { id: payment.id, OR: [{ sessionId: null }, { sessionId: session.id }] },
      data: { sessionId: session.id },
    });
    if (!stored.count) throw new DomainError("conflict");
  }
  const current = await db.reservation.findUnique({
    where: { id: reservation.id }, select: { status: true },
  });
  if (current?.status !== "PENDING_PAYMENT" || payment.expiresAt <= new Date()) {
    if (session.status === "open") await expireCheckout(session.id).catch(() => {
      log("payment.expire_failed", { outcome: "awaiting_webhook" }, "warn");
    });
    throw new DomainError("stripe_expired");
  }
  if (session.status !== "open" || !session.url) throw new DomainError("stripe_expired");
  const target = new URL(session.url);
  if (target.protocol !== "https:" || target.hostname !== "checkout.stripe.com" || target.username || target.password) {
    throw new DomainError("stripe_unavailable");
  }
  return { url: target.href, id: payment.id };
}

export function verifyStripeEvent(raw: string, signature: string) {
  const secret = stripeWebhookSecret();
  if (!secret) throw new DomainError("stripe_config");
  try {
    return stripeClient().webhooks.constructEvent(raw, signature, secret);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("validation");
  }
}

export async function applyStripeEvent(event: Stripe.Event) {
  if (event.livemode !== false || !["checkout.session.completed", "checkout.session.expired"].includes(event.type)) return;
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.object !== "checkout.session" || session.livemode !== false || session.mode !== "payment" ||
      !session.client_reference_id || !paymentIdPattern.test(session.client_reference_id) || !sessionIdPattern.test(session.id)) return;
  const checkout = { provider: "STRIPE" as const, id: session.client_reference_id, sessionId: session.id };
  if (event.type === "checkout.session.expired") {
    if (session.status === "expired") await settleCheckout({ ...checkout, state: "expired" });
    return;
  }
  const intentId = session.payment_intent;
  if (session.status !== "complete" || session.payment_status !== "paid" || typeof intentId !== "string" ||
      !/^pi_[a-zA-Z0-9]+$/.test(intentId)) return;
  await settleCheckout({ ...checkout, state: "paid", intentId, amount: session.amount_total, currency: session.currency });
}

export async function demoPaymentForToken(id: string, token: string | undefined) {
  if (!demoCheckoutEnabled() || !paymentIdPattern.test(id) || !token) return null;
  const reservation = await reservationByToken(token);
  if (reservation?.checkoutPayment?.id !== id || reservation.checkoutPayment.provider !== "DEMO") return null;
  return reservation;
}

export async function completeDemoPayment(id: string, token: string | undefined) {
  const reservation = await demoPaymentForToken(id, token);
  if (!reservation?.checkoutPayment) throw new DomainError("missing");
  if (reservation.status !== "PENDING_PAYMENT" || reservation.checkoutPayment.expiresAt <= new Date()) return;
  await settleCheckout({
    provider: "DEMO", id, sessionId: "demo_session_" + id, state: "paid",
    intentId: "demo_intent_" + id, amount: reservation.checkoutPayment.amount, currency: "czk",
  });
}

type CheckoutUpdate = { provider: CheckoutPaymentProvider; id: string; sessionId: string } & (
  { state: "expired" } |
  { state: "paid"; intentId: string; amount: number | null; currency: string | null }
);

async function settleCheckout(update: CheckoutUpdate) {
  const { id, sessionId, provider } = update;
  const result = await transaction(async tx => {
    const payment = await tx.checkoutPayment.findUnique({
      where: { id }, include: { reservation: { include: { items: true } } },
    });
    if (!payment || payment.provider !== provider || (payment.sessionId && payment.sessionId !== sessionId)) return null;
    const order = payment.reservation;
    if (update.state === "expired") {
      if (payment.status !== "PENDING" || order.status !== "PENDING_PAYMENT") return null;
      await tx.reservation.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      await tx.checkoutPayment.update({ where: { id }, data: { sessionId } });
      return { outcome: "expired" } as const;
    }
    const { intentId, amount, currency } = update;
    if (payment.intentId && payment.intentId !== intentId) return null;
    if (payment.status === "REFUND_PENDING") return { outcome: "refund_pending" } as const;
    if (payment.status !== "PENDING") return null;
    if (provider === "DEMO" && order.status !== "PENDING_PAYMENT") return null;
    const now = new Date();
    const settings = await getSettings(tx);
    const onTime = order.status === "PENDING_PAYMENT" && now < payment.expiresAt && now < order.cutoffAt &&
      now < cutoffFor(fromDbDate(order.pickupDate), settings);
    const matches = payment.amount === amount && currency === "czk";
    const redeemed = order.items.some(item => item.freeQuantity > 0);
    const loyaltyFits = !redeemed || (!!order.customerId &&
      await loyaltyBalance(tx, order.customerId, now, order.id) >= stampsPerReward);
    if (onTime && matches && loyaltyFits && await checkoutCapacityFits(tx, order, now)) {
      await tx.checkoutPayment.update({ where: { id }, data: { sessionId, intentId, status: "PAID" } });
      await tx.reservation.update({ where: { id: order.id }, data: { status: "CONFIRMED", paymentStatus: "PAID" } });
      return { outcome: "paid", items: order.items } as const;
    }
    await tx.checkoutPayment.update({ where: { id }, data: { sessionId, intentId, status: "REFUND_PENDING" } });
    if (order.status === "PENDING_PAYMENT") {
      await tx.reservation.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    }
    return { outcome: "refund_pending" } as const;
  });
  if (!result) return;
  if (result.outcome === "paid") logBooking(result.items, "ONLINE");
  log(provider === "DEMO" ? "payment.demo_outcome" : "payment.webhook_processed", { outcome: result.outcome });
  if (result.outcome === "refund_pending") await reconcileRefund(id);
}
