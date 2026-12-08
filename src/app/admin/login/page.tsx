import Link from "next/link";
import { redirect } from "next/navigation";
import { Wheat } from "lucide-react";
import { activeAdmin } from "@/lib/auth";
import { LoginForm } from "@/components/admin-client";
import { brandName } from "@/lib/brand";
import { demoAdminCredentials } from "@/lib/demo-credentials";

export const metadata = { title: "Přihlášení do správy" };
export default async function LoginPage() {
  if (await activeAdmin()) redirect("/admin");
  return <main className="login-page" id="obsah">
    <Link className="brand" href="/"><span><Wheat size={22} aria-hidden /></span>{brandName}</Link>
    <h1>Přihlášení do správy</h1>
    <LoginForm demo={demoAdminCredentials()} />
    <Link className="back-link" href="/">Zpět na nabídku</Link>
  </main>;
}
