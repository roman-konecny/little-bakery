import Link from "next/link";
import { Wheat } from "lucide-react";
import { HeaderCart } from "@/components/storefront";
import { WebVitals } from "@/components/web-vitals";
import { brandName } from "@/lib/brand";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { demoAdminCredentials, publishedDemoCustomer } from "@/lib/demo-credentials";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const { accounts } = await getCapabilities();
  const demoAdmin = demoAdminCredentials();
  const hasDemoCustomer = demoAdmin && accounts && await db.customer.findUnique({
    where: { email: publishedDemoCustomer.email, passwordHash: { not: null } }, select: { id: true },
  });
  const demoLogins = demoAdmin ? [
    { ...demoAdmin, title: "Správa pekárny", href: "/admin/login" },
    ...(hasDemoCustomer ? [{
      ...publishedDemoCustomer, title: "Zákaznický účet", href: "/account",
    }] : []),
  ] : [];
  return <>
    {process.env.NEXT_PUBLIC_WEB_VITALS === "true" && <WebVitals />}
    <header className="site-header"><div className="shell site-nav">
      <Link className="brand" href="/"><span><Wheat size={22} strokeWidth={1.5} aria-hidden /></span>{brandName}</Link>
      <nav aria-label="Hlavní navigace">
        <Link href="/">Nabídka</Link><Link href="/#vyzvednuti">Vyzvednutí</Link>
        {accounts && <Link href="/account">Můj účet</Link>}<HeaderCart />
      </nav>
    </div></header>
    {children}
    <footer className="site-footer"><div className="shell">
      <div className="footer-main">
        <span className="footer-brand">{brandName}</span>
        <div className="footer-links">
          <Link href="/#vyzvednuti">Vyzvednutí</Link>
          {accounts && <Link href="/account">Můj účet</Link>}
          <Link href="/admin">Pro pekárnu</Link>
        </div>
      </div>
      {demoLogins.length > 0 && <details className="demo-tip">
        <summary>Ukázkové přihlášení</summary>
        <div className="demo-tip-logins">
          {demoLogins.map(login => <section key={login.href} aria-label={login.title}>
            <h2><Link href={login.href}>{login.title}</Link></h2>
            <dl>
              <div><dt>E-mail</dt><dd><code>{login.email}</code></dd></div>
              <div><dt>Heslo</dt><dd><code>{login.password}</code></dd></div>
            </dl>
          </section>)}
        </div>
      </details>}
    </div></footer>
  </>;
}
