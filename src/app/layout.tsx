import type { Metadata } from "next";
import { indexable, siteUrl } from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: { default: "Little bakery", template: "%s | Little bakery" },
  description: "Chléb a pečivo k rezervaci a vyzvednutí v Little bakery.",
  robots: { index: indexable, follow: indexable },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="cs"><body><a className="skip-link" href="#obsah">Přeskočit na obsah</a>{children}</body></html>;
}
