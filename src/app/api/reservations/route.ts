import { NextResponse, type NextRequest } from "next/server";
import { createReservation } from "@/lib/bakery";
import { DomainError, errors } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { clientKey, limit } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const id = requestId(request.headers.get("x-request-id"));
  const headers = { "x-request-id": id, "cache-control": "private, no-store" };
  try {
    const order = await operation(id, "checkout.submit", async () => {
      const origin = new URL(process.env.NEXTAUTH_URL || request.nextUrl.origin).origin;
      if (request.headers.get("origin") !== origin ||
          !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) throw new DomainError("validation");
      await limit("reservation.create", clientKey(request.headers), 45, 600);
      const reader = request.body?.getReader();
      if (!reader) throw new DomainError("validation");
      const decoder = new TextDecoder();
      let size = 0;
      let body = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16000) {
          await reader.cancel();
          throw new DomainError("validation");
        }
        body += decoder.decode(value, { stream: true });
      }
      let input: unknown;
      try {
        input = JSON.parse(body + decoder.decode());
      } catch {
        throw new DomainError("validation");
      }
      return createReservation(input, "ONLINE");
    });
    return NextResponse.json(order, { status: 201, headers });
  } catch (error) {
    const code = error instanceof DomainError ? error.code : "unavailable";
    const status = code === "unavailable" ? 500 : code === "rate_limit" ? 429 :
      ["capacity", "cutoff", "conflict"].includes(code) ? 409 : 400;
    return NextResponse.json({ error: errors[code], requestId: id }, { status, headers });
  }
}
