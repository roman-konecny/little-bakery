"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ClipboardList, LogOut, Printer, Settings, ShoppingBag, Wheat } from "lucide-react";
import { Button } from "./ui/button";
import { formatDate } from "@/lib/format";

const links = [
  { href: "/admin", label: "Sklad", icon: ClipboardList },
  { href: "/admin/reservations", label: "Rezervace", icon: ShoppingBag },
  { href: "/admin/products", label: "Sortiment", icon: Wheat },
  { href: "/admin/settings", label: "Nastavení", icon: Settings },
];

export function AdminNav() {
  const path = usePathname();
  return <header className="admin-header no-print">
    <div className="admin-shell"><Link className="brand" href="/admin"><span><Wheat size={21} aria-hidden /></span>Little bakery</Link>
      <nav aria-label="Správa pekárny">
        {links.map(({ href, label, icon: Icon }) => <Link href={href} key={href} aria-current={path === href ? "page" : undefined}>
          <Icon size={17} aria-hidden />{label}</Link>)}
      </nav>
      <div className="admin-header-actions">
        <Link className="ops-button quiet admin-site-link" href="/" aria-label="Na web" title="Na web">
          <ArrowUpRight size={17} aria-hidden /> <span>Na web</span>
        </Link>
        <Button className="secondary sign-out" aria-label="Odhlásit se" onClick={() => signOut({ callbackUrl: "/admin/login" })}>
          <LogOut size={17} aria-hidden /> <span>Odhlásit se</span>
        </Button>
      </div>
    </div>
  </header>;
}

export function PrintButton() {
  return <Button className="ops-button primary no-print" onClick={() => window.print()}><Printer size={17} aria-hidden /> Vytisknout plán</Button>;
}

export function AdminDateField({ date }: { date: string }) {
  return <label className="ops-date-field">
    <CalendarDays size={16} aria-hidden />
    <span aria-hidden>{formatDate(date)} {date.slice(0, 4)}</span>
    <input type="date" name="date" aria-label="Den vyzvednutí" defaultValue={date} required
      onClick={event => {
        try { event.currentTarget.showPicker(); } catch { /* The native input remains keyboard-accessible. */ }
      }}
      onChange={event => { if (event.currentTarget.validity.valid) event.currentTarget.form?.requestSubmit(); }} />
  </label>;
}

export function LoginForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError(false);
    try {
      const result = await signIn("credentials", {
        email: String(fields.get("email")).trim().toLowerCase(), password: fields.get("password"),
        redirect: false, callbackUrl: "/admin",
      });
      if (result?.ok && !result.error) {
        router.replace("/admin");
        router.refresh();
        return;
      }
      setError(true);
    } catch { setError(true); }
    finally { setPending(false); }
  }
  return <form className="form-panel field-grid" onSubmit={submit}>
    <label>E-mail<input name="email" type="email" maxLength={254} autoComplete="username" required /></label>
    <label>Heslo<input name="password" type="password" maxLength={200} autoComplete="current-password" required /></label>
    {error && <p role="alert" className="notice error">Přihlášení se nezdařilo. Zkontrolujte údaje nebo to zkuste později.</p>}
    <Button type="submit" disabled={pending}>{pending ? "Přihlašujeme…" : "Přihlásit se"}</Button>
  </form>;
}
