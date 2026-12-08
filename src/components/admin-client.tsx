"use client";

import { useActionState, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ClipboardList, LogOut, Printer, Settings, ShoppingBag, Wheat } from "lucide-react";
import { Button } from "./ui/button";
import { brandName } from "@/lib/brand";
import { formatDate } from "@/lib/format";
import { updateClosing } from "@/app/admin/actions";

const links = [
  { href: "/admin", label: "Sklad", icon: ClipboardList },
  { href: "/admin/reservations", label: "Rezervace", icon: ShoppingBag },
  { href: "/admin/products", label: "Sortiment", icon: Wheat },
  { href: "/admin/settings", label: "Nastavení", icon: Settings },
];

export function AdminNav() {
  const path = usePathname();
  return <header className="admin-header no-print">
    <div className="admin-shell"><Link className="brand" href="/admin"><span><Wheat size={21} aria-hidden /></span>{brandName}</Link>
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

const closingFields = [
  ["actualProduced", "Upečeno"],
  ["walkInSold", "Prodáno u pultu"],
  ["unsold", "Zbylo"],
] as const;

type ClosingRow = { id: string; name: string; collected: number; total: number;
  actual?: Record<(typeof closingFields)[number][0], number | null> };

export function ClosingForm({ date, rows }: { date: string; rows: ClosingRow[] }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, submit, pending] = useActionState(updateClosing, {});
  return <form className="capacity-body closing-form" action={submit}>
    <input type="hidden" name="date" value={date} />
    <p>Jednou po skončení dne. Upečené kusy se musí rovnat vydaným rezervacím, prodeji u pultu a zbylým kusům. Úplně prázdné řádky se neuloží.</p>
    {rows.map(row => <fieldset className="closing-row" key={row.id} disabled={pending}>
      <legend>{row.name} <span>Vydáno na rezervace {row.collected} ks · Plán {row.total} ks</span></legend>
      <input type="hidden" name="productId" value={row.id} />
      {closingFields.map(([field, label]) => {
        const key = field + ":" + row.id;
        const stored = row.actual?.[field];
        return <label key={field}>{label}<input type="number" min={0} max={5000} name={key}
          value={values[key] ?? (stored == null ? "" : String(stored))}
          onChange={event => {
            const value = event.currentTarget.value;
            setValues(current => ({ ...current, [key]: value }));
          }} /></label>;
      })}
    </fieldset>)}
    {result.message && <p className={result.ok ? "ops-success-note" : "ops-form-error"}
      role={result.ok ? "status" : "alert"}>{result.message}</p>}
    <Button type="submit" className="ops-button" disabled={pending}>{pending ? "Ukládáme…" : "Uložit uzávěrku"}</Button>
  </form>;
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

export function LoginForm({ customer = false, demo }: {
  customer?: boolean;
  demo?: { email: string; password: string } | null;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError(false);
    try {
      const target = customer ? "/account" : "/admin";
      const result = await signIn(customer ? "customer" : "credentials", {
        email: String(fields.get("email")).trim().toLowerCase(), password: fields.get("password"),
        redirect: false, callbackUrl: target,
      });
      if (result?.ok && !result.error) {
        window.location.assign(target);
        return;
      }
      setError(true);
    } catch { setError(true); }
    finally { setPending(false); }
  }
  return <form className="form-panel field-grid" onSubmit={submit}>
    <label>E-mail<input name="email" type="email" maxLength={254} autoComplete="username" required /></label>
    <label>Heslo<input name="password" type="password" maxLength={200} autoComplete="current-password" required /></label>
    {demo && <details className="demo-tip">
      <summary>Ukázkové přihlášení</summary>
      <dl>
        <div><dt>E-mail</dt><dd><code>{demo.email}</code></dd></div>
        <div><dt>Heslo</dt><dd><code>{demo.password}</code></dd></div>
      </dl>
    </details>}
    {error && <p role="alert" className="notice error">Přihlášení se nezdařilo. Zkontrolujte údaje nebo to zkuste později.</p>}
    <Button type="submit" disabled={pending}>{pending ? "Přihlašujeme…" : "Přihlásit se"}</Button>
  </form>;
}

export function CustomerSignOut() {
  return <Button className="button secondary" onClick={() => signOut({ callbackUrl: "/account" })}>Odhlásit se</Button>;
}
