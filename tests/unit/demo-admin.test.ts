import { afterEach, describe, expect, it, vi } from "vitest";
import { demoAdminCredentials } from "../../src/lib/demo-credentials";

const email = "demo@littlebakery.example";
const password = "local-bakery-demo-2026";

function configureDemo() {
  vi.stubEnv("DEMO_SEED", "true");
  vi.stubEnv("SEO_INDEXABLE", "false");
  vi.stubEnv("DEMO_ADMIN_EMAIL", email);
  vi.stubEnv("DEMO_ADMIN_PASSWORD", password);
}

afterEach(() => vi.unstubAllEnvs());

describe("published demo credentials", () => {
  it("shows the published pair on the unindexed demo", () => {
    configureDemo();
    expect(demoAdminCredentials()).toEqual({ email, password });
  });

  it.each([
    ["DEMO_SEED", "false"],
    ["SEO_INDEXABLE", "true"],
    ["DEMO_ADMIN_EMAIL", "owner@example.test"],
    ["DEMO_ADMIN_PASSWORD", "a-deployment-specific-secret"],
  ])("hides the tip when %s is %s", (key, value) => {
    configureDemo();
    vi.stubEnv(key, value);
    expect(demoAdminCredentials()).toBeNull();
  });
});
