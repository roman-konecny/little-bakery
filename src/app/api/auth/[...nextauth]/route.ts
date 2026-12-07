import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { demoLoginEnabled } from "@/lib/demo-login";
import { demoCredentialsId } from "@/lib/demo-providers";

async function handler(request: NextRequest, context: { params: Promise<{ nextauth: string[] }> }) {
  const enabled = await getCapabilities();
  const providers = authOptions.providers.filter(({ id }) =>
    id === "credentials" || (enabled.accounts && (id !== demoCredentialsId || demoLoginEnabled())));
  return NextAuth({ ...authOptions, providers })(request, context);
}
export { handler as GET, handler as POST };
