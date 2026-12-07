import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CheckoutForm } from "@/components/storefront";
import { catalog, getSettings } from "@/lib/bakery";
import { activeCustomer } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { cutoffFor, dateSchema, localDate, pickupWindows, selectableDates } from "@/lib/domain";
import { loyaltyBalance } from "@/lib/loyalty";
import { stampsPerReward } from "@/lib/loyalty-rules";
import { privateMetadata } from "@/lib/seo";
import { checkoutHoldMs, checkoutProvider, stripeMinimumMinor } from "@/lib/stripe-config";

export const metadata = { ...privateMetadata, title: "Rezervace pečiva" };
export const dynamic = "force-dynamic";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const [settings, query, enabled, customer] = await Promise.all([getSettings(), searchParams, getCapabilities(), activeCustomer()]);
  const now = new Date();
  const dates = selectableDates(settings, now);
  const date = dateSchema.safeParse(query.date).data ?? dates[0] ?? localDate();
  const [products, stamps] = await Promise.all([
    catalog(date, now),
    customer && enabled.loyalty ? loyaltyBalance(db, customer.id, now) : 0,
  ]);
  const provider = enabled.stripe && cutoffFor(date, settings).getTime() - now.getTime() > checkoutHoldMs
    ? checkoutProvider() : null;
  return <main className="shell public-main checkout-main" id="obsah">
    <Link className="back-link" href="/"><ArrowLeft size={17} aria-hidden /> Zpět na nabídku</Link>
    <div className="store-intro"><h1>Rezervace pečiva</h1></div>
    {enabled.accounts && !customer && <p className="checkout-account"><Link href="/account">Přihlásit se</Link> nebo pokračujte bez účtu.</p>}
    <CheckoutForm key={customer?.id ?? "guest"} date={date} dates={dates} products={products} customer={customer}
      hasBreadReward={stamps >= stampsPerReward}
      cardPayment={provider ? { minimum: stripeMinimumMinor, demo: provider === "DEMO" } : undefined}
      windows={dates.includes(date) ? pickupWindows(date, settings).map(({ id }) => ({ id })) : []} />
  </main>;
}
