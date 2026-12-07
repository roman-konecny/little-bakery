import { db } from "../src/lib/db";
import { log, operation, requestId } from "../src/lib/observability";
import { reconcileRefund } from "../src/lib/stripe";
import { stripeTestKey } from "../src/lib/stripe-config";

async function retry() {
  if (!stripeTestKey()) throw new Error("A Stripe test key is required.");
  const pending = await db.checkoutPayment.findMany({
    where: { status: "REFUND_PENDING" }, orderBy: { expiresAt: "asc" }, take: 100, select: { id: true },
  });
  let failures = 0;
  for (const payment of pending) {
    try {
      await reconcileRefund(payment.id);
    } catch {
      failures++;
      log("payment.refund_pending", { outcome: "retry_required" }, "warn");
    }
  }
  if (failures) process.exitCode = 1;
}

operation(requestId(null), "payment.refund_reconcile", retry).catch(() => { process.exitCode = 1; })
  .finally(() => db.$disconnect());
