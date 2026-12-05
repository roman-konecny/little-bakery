import { db } from "@/lib/db";
import { operation, requestId } from "@/lib/observability";

export async function GET(request: Request) {
  const id = requestId(request.headers.get("x-request-id"));
  const headers = { "Cache-Control": "no-store", "x-request-id": id };
  try {
    await operation(id, "health.readiness", () => db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '900ms'`;
      await tx.$queryRaw`SELECT 1`;
    }, { maxWait: 900, timeout: 1000 }));
    return Response.json({ status: "ready" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
