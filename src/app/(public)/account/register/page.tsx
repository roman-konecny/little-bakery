import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { activeCustomer } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { privateMetadata } from "@/lib/seo";
import { registerCustomer } from "../actions";

export const metadata = { ...privateMetadata, title: "Vytvořit účet" };
export const dynamic = "force-dynamic";

export default async function RegistrationPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await getCapabilities()).accounts) notFound();
  if (await activeCustomer()) redirect("/account");
  const { error } = await searchParams;
  return <main className="reservation-page" id="obsah">
    <h1>Vytvořit účet</h1>
    <form className="form-panel field-grid" action={registerCustomer}>
      <label>Jméno a příjmení<input name="name" autoComplete="name" minLength={2} maxLength={100} required /></label>
      <label>E-mail<input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
      <label>Heslo<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <p>Použijte alespoň 12 znaků.</p>
      {error && <p className="notice error" role="alert">Účet se nepodařilo vytvořit. Zkontrolujte údaje a zkuste to znovu.</p>}
      <Button type="submit">Vytvořit účet</Button>
    </form>
    <Link className="back-link" href="/account">Zpět k přihlášení</Link>
  </main>;
}
