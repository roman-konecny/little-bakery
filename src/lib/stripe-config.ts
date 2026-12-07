export function stripeTestKey() {
  const key = process.env.STRIPE_SECRET_KEY;
  return key?.startsWith("sk_test_") || key?.startsWith("rk_test_") ? key : undefined;
}

export function stripeWebhookSecret() {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  return secret?.startsWith("whsec_") ? secret : undefined;
}

export function stripeConfigured() {
  return Boolean(stripeTestKey() && stripeWebhookSecret());
}

export function demoCheckoutEnabled() {
  return process.env.STRIPE_DEMO_MODE === "true" && process.env.DEMO_SEED === "true" &&
    process.env.SEO_INDEXABLE !== "true";
}

export function checkoutProvider() {
  if (demoCheckoutEnabled()) return "DEMO";
  return stripeConfigured() ? "STRIPE" : null;
}

// Stripe requires at least 30 minutes from session creation to expiry.
export const checkoutHoldMs = 35 * 60 * 1000;
export const minimumCheckoutHoldMs = 31 * 60 * 1000;
export const stripeMinimumMinor = 1500;
