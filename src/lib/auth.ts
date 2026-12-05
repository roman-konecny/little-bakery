import { getServerSession, type NextAuthOptions } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { db } from "./db";
import { DomainError } from "./domain";
import { operation, requestId } from "./observability";
import { clientKey, limit } from "./rate-limit";
import { checkPassword } from "./security";

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/admin/login", error: "/admin/login" },
  logger: { error() {}, warn() {}, debug() {} },
  providers: [Credentials({
    name: "Little bakery",
    credentials: { email: { type: "email" }, password: { type: "password" } },
    async authorize(credentials, request) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers ?? {})) {
        if (typeof value === "string") headers.set(key, value);
      }
      try {
        return await operation(requestId(headers.get("x-request-id")), "auth.login", async () => {
          await limit("admin.login", clientKey(headers), 12, 300);
          const input = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) }).safeParse(credentials);
          if (!input.success) throw new DomainError("validation");
          const admin = await db.adminUser.findUnique({ where: { email: input.data.email.toLowerCase() } });
          if (!checkPassword(input.data.password, admin?.passwordHash) || !admin?.active) throw new DomainError("unauthenticated");
          return { id: admin.id, email: admin.email };
        });
      } catch {
        return null;
      }
    },
  })],
};

export const activeAdmin = cache(async function () {
  const session = await getServerSession(authOptions);
  return session?.user?.email ? db.adminUser.findFirst({
    where: { email: session.user.email, active: true }, select: { id: true },
  }) : null;
});

export async function requireAdmin() {
  if (!await activeAdmin()) throw new DomainError("unauthenticated");
}

export async function requireAdminPage() {
  if (!await activeAdmin()) redirect("/admin/login");
}
