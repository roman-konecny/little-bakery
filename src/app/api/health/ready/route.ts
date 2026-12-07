import { db } from "@/lib/db";
import { operation, requestId } from "@/lib/observability";
import { applicationSecret } from "@/lib/security";

function checkConfiguration() {
  applicationSecret();
  const site = new URL(process.env.SITE_URL ?? "");
  const auth = new URL(process.env.NEXTAUTH_URL ?? "");
  const localHttp = site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname);
  if (site.origin !== auth.origin || (!localHttp && site.protocol !== "https:") ||
      site.href !== site.origin + "/" || auth.href !== auth.origin + "/") {
    throw new Error("Invalid application origin");
  }
}

export async function GET(request: Request) {
  const id = requestId(request.headers.get("x-request-id"));
  const headers = { "Cache-Control": "no-store", "x-request-id": id };
  try {
    await operation(id, "health.configuration", async () => checkConfiguration());
    await operation(id, "health.readiness", () => db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '900ms'`;
      await tx.$queryRaw`SELECT 1`;
    }, { maxWait: 900, timeout: 1000 }));
    return Response.json({ status: "ready" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
