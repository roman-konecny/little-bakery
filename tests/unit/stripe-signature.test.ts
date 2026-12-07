import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyStripeEvent } from "@/lib/payments";
import { checkoutProvider, stripeConfigured } from "@/lib/stripe-config";

afterEach(() => vi.unstubAllEnvs());

describe("Stripe webhook signature", () => {
  it("accepts signed raw JSON and rejects altered or old signatures", () => {
    const secret = "whsec_disposable_fixture";
    const sdk = new Stripe("sk_test_disposable_fixture");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_disposable_fixture");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
    const payload = JSON.stringify({ type: "checkout.session.completed", livemode: false });
    const signature = sdk.webhooks.generateTestHeaderString({ payload, secret });
    expect(verifyStripeEvent(payload, signature).type).toBe("checkout.session.completed");
    expect(() => verifyStripeEvent(payload + "\n", signature)).toThrow("validation");
    const stale = sdk.webhooks.generateTestHeaderString({ payload, secret, timestamp: Math.floor(Date.now() / 1000) - 600 });
    expect(() => verifyStripeEvent(payload, stale)).toThrow("validation");
  });

  it("refuses live keys even with a webhook secret", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_disposable_fixture");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_disposable_fixture");
    expect(stripeConfigured()).toBe(false);
  });

  it("only exposes simulation in explicitly enabled, non-indexed demo data", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    vi.stubEnv("STRIPE_DEMO_MODE", "true");
    vi.stubEnv("DEMO_SEED", "false");
    vi.stubEnv("SEO_INDEXABLE", "false");
    expect(checkoutProvider()).toBeNull();
    vi.stubEnv("DEMO_SEED", "true");
    expect(checkoutProvider()).toBe("DEMO");
    vi.stubEnv("SEO_INDEXABLE", "true");
    expect(checkoutProvider()).toBeNull();
  });
});
