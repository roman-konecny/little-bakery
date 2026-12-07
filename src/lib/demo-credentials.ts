export const demoEmailSuffix = "@demo.littlebakery.example";

export const publishedDemoCustomer = {
  name: "Ukázkový zákazník",
  email: "zakaznik" + demoEmailSuffix,
  password: "local-customer-demo-2026",
} as const;

const publishedDemoAdmin = {
  email: "demo@littlebakery.example",
  password: "local-bakery-demo-2026",
} as const;

export function demoAdminCredentials() {
  if (process.env.DEMO_SEED !== "true" || process.env.SEO_INDEXABLE === "true") return null;
  if (process.env.DEMO_ADMIN_EMAIL?.trim().toLowerCase() !== publishedDemoAdmin.email ||
      process.env.DEMO_ADMIN_PASSWORD !== publishedDemoAdmin.password) return null;
  return publishedDemoAdmin;
}
