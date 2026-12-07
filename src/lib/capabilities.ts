import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { defaultSchedule, DomainError } from "./domain";
import { transaction } from "./transaction";
import { checkoutProvider } from "./stripe-config";

const capabilityConfig = {
  recurring: { release: "RELEASE_RECURRING", bakery: "recurringEnabled" },
  recommendations: { release: "RELEASE_DEMAND_RECOMMENDATIONS", bakery: "recommendationsEnabled" },
  accounts: { release: "RELEASE_CUSTOMER_ACCOUNTS", bakery: "customerAccountsEnabled" },
  loyalty: { release: "RELEASE_LOYALTY_CARDS", bakery: "loyaltyEnabled" },
  stripe: { release: "RELEASE_STRIPE_PAYMENTS", bakery: "stripePaymentsEnabled" },
} as const;

export type Capability = keyof typeof capabilityConfig;
export const capabilities = Object.keys(capabilityConfig) as Capability[];

export function isReleased(capability: Capability) {
  return process.env[capabilityConfig[capability].release] === "true";
}

export async function getCapabilities(reader: Prisma.TransactionClient = db) {
  const released = capabilities.filter(isReleased);
  const saved = released.length ? await reader.bakerySettings.findUnique({
    where: { id: 1 },
    select: {
      recurringEnabled: true, recommendationsEnabled: true, customerAccountsEnabled: true,
      loyaltyEnabled: true, stripePaymentsEnabled: true,
    },
  }) : null;
  return Object.fromEntries(capabilities.map(capability => [
    capability, released.includes(capability) && saved?.[capabilityConfig[capability].bakery] === true &&
      (capability !== "loyalty" || (released.includes("accounts") && saved.customerAccountsEnabled)),
  ])) as Record<Capability, boolean>;
}

export async function requireCapability(capability: Capability, reader: Prisma.TransactionClient) {
  if (!(await getCapabilities(reader))[capability]) throw new DomainError("missing");
}

export async function setCapability(capability: Capability, enabled: boolean) {
  if (!isReleased(capability)) throw new DomainError("missing");
  if (capability === "stripe" && enabled && !checkoutProvider()) throw new DomainError("stripe_config");
  const { week, ...schedule } = defaultSchedule;
  const setting = { [capabilityConfig[capability].bakery]: enabled };
  await transaction(async tx => {
    if (capability === "loyalty" && enabled && !(await getCapabilities(tx)).accounts) throw new DomainError("loyalty_accounts");
    await tx.bakerySettings.upsert({
      where: { id: 1 }, update: setting,
      create: { id: 1, ...schedule, openingDays: week.map(day => day.day), pickupWindows: week, ...setting },
    });
  });
}
