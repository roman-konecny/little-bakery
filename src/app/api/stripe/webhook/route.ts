import { DomainError } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { applyStripeEvent, verifyStripeEvent } from "@/lib/payments";
import { readBody } from "@/lib/request-body";
import { stripeConfigured } from "@/lib/stripe-config";

export async function POST(request: Request) {
  const id = requestId(request.headers.get("x-request-id"));
  const headers = { "x-request-id": id, "cache-control": "private, no-store" };
  if (!stripeConfigured()) return new Response(null, { status: 404, headers });
  try {
    await operation(id, "payment.webhook", async () => {
      const signature = request.headers.get("stripe-signature");
      if (!signature) throw new DomainError("validation");
      await applyStripeEvent(verifyStripeEvent(await readBody(request, 256000), signature));
    });
    return new Response(null, { status: 204, headers });
  } catch (error) {
    const invalid = error instanceof DomainError && error.code === "validation";
    return new Response(null, { status: invalid ? 400 : 500, headers });
  }
}
