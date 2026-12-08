import Link from "next/link";
import { Wheat } from "lucide-react";
import { HeaderCart } from "@/components/storefront";
import { WebVitals } from "@/components/web-vitals";
import { brandName } from "@/lib/brand";
import { getCapabilities } from "@/lib/capabilities";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const { accounts } = await getCapabilities();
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
    </div></footer>
  </>;
}
