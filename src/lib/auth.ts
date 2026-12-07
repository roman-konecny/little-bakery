import { getServerSession, type NextAuthOptions } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { brandName } from "./brand";
import { db } from "./db";
import { getCapabilities } from "./capabilities";
import { demoAdminCredentials, publishedDemoCustomer } from "./demo-credentials";
import { demoCustomer, demoLoginEnabled } from "./demo-login";
import { demoCredentialsId, demoProviders } from "./demo-providers";
import { DomainError } from "./domain";
import { operation, requestId } from "./observability";
import { clientKey, limit } from "./rate-limit";
import { checkPassword } from "./security";

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/admin/login", error: "/admin/login" },
  logger: { error() {}, warn() {}, debug() {} },
  callbacks: {
    jwt({ token, account, user }) {
      if (user && account) token.actor = account.provider === "credentials" ? "admin" : "customer";
      return token;
    },
    session({ session, token }) {
      session.actor = token.actor;
      session.subject = token.sub;
      return session;
    },
  },
  providers: [Credentials({
    name: brandName,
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
  }), { ...Credentials({
    id: "customer",
    name: "Zákaznický účet",
    credentials: { email: { type: "email" }, password: { type: "password" } },
    async authorize(credentials, request) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers ?? {})) {
        if (typeof value === "string") headers.set(key, value);
      }
      try {
        return await operation(requestId(headers.get("x-request-id")), "auth.customer_login", async () => {
          if (!(await getCapabilities()).accounts) throw new DomainError("missing");
          await limit("customer.login", clientKey(headers), 20, 300);
          const input = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).safeParse(credentials);
          if (!input.success) throw new DomainError("validation");
          const email = input.data.email.toLowerCase();
          await limit("customer.login_email", email, 10, 300);
          if (email === publishedDemoCustomer.email && !demoAdminCredentials()) throw new DomainError("unauthenticated");
          const customer = await db.customer.findUnique({ where: { email } });
          if (!checkPassword(input.data.password, customer?.passwordHash ?? undefined) || !customer?.passwordHash) {
            throw new DomainError("unauthenticated");
          }
          return { id: customer.id, name: customer.name, email: customer.email };
        });
      } catch {
        return null;
      }
    },
  }), id: "customer" }, { ...Credentials({
    id: demoCredentialsId,
    name: "Ukázkové přihlášení",
    credentials: { provider: { type: "text" } },
    async authorize(credentials, request) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers ?? {})) {
        if (typeof value === "string") headers.set(key, value);
      }
      try {
        return await operation(requestId(headers.get("x-request-id")), "auth.demo_login", async () => {
          if (!demoLoginEnabled() || !(await getCapabilities()).accounts) throw new DomainError("missing");
          await limit("customer.demo_login", clientKey(headers), 20, 300);
          const provider = z.enum(demoProviders).safeParse(credentials?.provider);
          if (!provider.success) throw new DomainError("validation");
          return demoCustomer(provider.data);
        });
      } catch {
        return null;
      }
    },
  }), id: demoCredentialsId }],
};

export const activeAdmin = cache(async function () {
  const session = await getServerSession(authOptions);
  return session?.subject && session.actor !== "customer" ? db.adminUser.findFirst({
    where: { id: session.subject, active: true }, select: { id: true },
  }) : null;
});

export const activeCustomer = cache(async function () {
  if (!(await getCapabilities()).accounts) return null;
  const session = await getServerSession(authOptions);
  return session?.actor === "customer" && session.subject ? db.customer.findFirst({
    where: {
      id: session.subject,
      ...(!demoLoginEnabled() ? { demoIdentity: null } : {}),
      ...(!demoAdminCredentials() ? { email: { not: publishedDemoCustomer.email } } : {}),
    },
    select: { id: true, name: true, email: true },
  }) : null;
});

export async function requireAdmin() {
  if (!await activeAdmin()) throw new DomainError("unauthenticated");
}

export async function requireAdminPage() {
  if (!await activeAdmin()) redirect("/admin/login");
}
