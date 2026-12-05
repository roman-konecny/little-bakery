import { z } from "zod";
import { log } from "@/lib/observability";

export function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_WEB_VITALS !== "true") return new Response(null, { status: 404 });
  const url = new URL(request.url);
  const origin = new URL(process.env.NEXTAUTH_URL || url.origin).origin;
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
  const result = z.object({
    name: z.enum(["LCP", "INP", "CLS"]),
    surface: z.enum(["catalog", "product"]),
    value: z.string().regex(/^\d{1,6}(?:\.\d{1,3})?$/).transform(Number),
  }).safeParse(Object.fromEntries(url.searchParams));
  if (!result.success) return new Response(null, { status: 400 });
  log("vitals." + result.data.name.toLowerCase(), { source: result.data.surface, measurement: result.data.value });
  return new Response(null, { status: 204 });
}
