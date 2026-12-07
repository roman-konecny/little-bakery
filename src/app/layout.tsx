import type { Metadata } from "next";
import { brandName } from "@/lib/brand";
import { indexable, siteUrl } from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: { default: brandName, template: "%s | " + brandName },
  description: "Chléb a pečivo k rezervaci a vyzvednutí v Malém pekařství.",
  robots: { index: indexable, follow: indexable },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="cs"><body><a className="skip-link" href="#obsah">Přeskočit na obsah</a>{children}</body></html>;
}
