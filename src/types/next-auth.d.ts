import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    actor?: "admin" | "customer";
    subject?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    actor?: "admin" | "customer";
  }
}
