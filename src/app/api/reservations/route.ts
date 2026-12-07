import { NextResponse, type NextRequest } from "next/server";
import { activeCustomer } from "@/lib/auth";
import { createReservation } from "@/lib/bakery";
import { DomainError, errors } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { clientKey, limit } from "@/lib/rate-limit";
import { hostedCheckout, paymentCookieName, paymentReturnPath } from "@/lib/payments";
import { readBody } from "@/lib/request-body";

export async function POST(request: NextRequest) {
  const id = requestId(request.headers.get("x-request-id"));
  const headers = { "x-request-id": id, "cache-control": "private, no-store" };
  try {
    const order = await operation(id, "checkout.submit", async () => {
      const origin = new URL(process.env.NEXTAUTH_URL || request.nextUrl.origin).origin;
      if (request.headers.get("origin") !== origin ||
          !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) throw new DomainError("validation");
      await limit("reservation.create", clientKey(request.headers), 45, 600);
      const body = await readBody(request, 16000);
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        throw new DomainError("validation");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new DomainError("validation");
      const { paymentMethod, rewardProductId, ...fields } = input as Record<string, unknown>;
      if (paymentMethod !== undefined && paymentMethod !== "STRIPE" && paymentMethod !== "PICKUP") throw new DomainError("validation");
      if (rewardProductId !== undefined && (typeof rewardProductId !== "string" ||
          !/^[a-z0-9]{1,40}$/.test(rewardProductId))) throw new DomainError("validation");
      const customer = await activeCustomer();
      if (customer) fields.email = customer.email;
      const booked = await createReservation(fields, "ONLINE", {
        ...(customer ? { customerId: customer.id } : {}),
        ...(paymentMethod === "STRIPE" ? { stripe: true } : {}),
        ...(rewardProductId !== undefined ? { rewardProductId } : {}),
      });
      if (paymentMethod !== "STRIPE") return booked;
      try {
        return { ...booked, payment: await hostedCheckout(booked.token) };
      } catch (error) {
        const code = error instanceof DomainError ? error.code : "stripe_unavailable";
        return { ...booked, paymentError: errors[code] };
      }
    });
    if ("paymentError" in order && order.paymentError) {
      return NextResponse.json({ error: order.paymentError, paymentToken: order.token, requestId: id }, { status: 503, headers });
    }
    if ("payment" in order && order.payment) {
      const response = NextResponse.json({ paymentUrl: order.payment.url }, { status: 201, headers });
      response.cookies.set(paymentCookieName(order.payment.id), order.token, {
        httpOnly: true, secure: new URL(process.env.SITE_URL || request.nextUrl.origin).protocol === "https:",
        sameSite: "lax", path: paymentReturnPath, maxAge: 86400,
      });
      return response;
    }
    return NextResponse.json(order, { status: 201, headers });
  } catch (error) {
    const code = error instanceof DomainError ? error.code : "unavailable";
    const status = code === "unavailable" ? 500 : code === "rate_limit" ? 429 :
      ["capacity", "cutoff", "conflict", "loyalty_reward", "stripe_cutoff", "stripe_amount", "stripe_unavailable"].includes(code) ? 409 : 400;
    return NextResponse.json({ error: errors[code], requestId: id }, { status, headers });
  }
}
