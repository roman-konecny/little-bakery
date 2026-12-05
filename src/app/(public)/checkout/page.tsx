import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CheckoutForm } from "@/components/storefront";
import { catalog, getSettings } from "@/lib/bakery";
import { dateSchema, localDate, pickupWindows, selectableDates } from "@/lib/domain";
import { privateMetadata } from "@/lib/seo";

export const metadata = { ...privateMetadata, title: "Rezervace pečiva" };
export const dynamic = "force-dynamic";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const [settings, query] = await Promise.all([getSettings(), searchParams]);
  const dates = selectableDates(settings);
  const date = dateSchema.safeParse(query.date).data ?? dates[0] ?? localDate();
  const products = await catalog(date);
  return <main className="shell public-main checkout-main" id="obsah">
    <Link className="back-link" href="/"><ArrowLeft size={17} aria-hidden /> Zpět na nabídku</Link>
    <div className="store-intro"><h1>Rezervace pečiva</h1></div>
    <CheckoutForm date={date} dates={dates} products={products}
      windows={dates.includes(date) ? pickupWindows(date, settings).map(({ id }) => ({ id })) : []} />
  </main>;
}
