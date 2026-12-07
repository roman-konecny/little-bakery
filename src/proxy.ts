import { NextResponse, type NextRequest } from "next/server";

export default async function proxy(request: NextRequest) {
  const id = crypto.randomUUID();
  const path = request.nextUrl.pathname;
  if ((path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/login") {
    const { getToken } = await import("next-auth/jwt");
    const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
    if (!token || token.actor === "customer") {
      const response = NextResponse.redirect(new URL("/admin/login", request.url), request.method === "POST" ? 303 : 307);
      response.headers.set("x-request-id", id);
      response.headers.set("cache-control", "private, no-store");
      response.headers.set("x-robots-tag", "noindex, nofollow");
      response.headers.set("referrer-policy", "no-referrer");
      return response;
    }
  }
  const headers = new Headers(request.headers);
  headers.set("x-request-id", id);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", id);
  return response;
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|products/).*)"],
};
