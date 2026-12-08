import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerSignOut, LoginForm } from "@/components/admin-client";
import { DemoLoginButtons } from "@/components/demo-login-buttons";
import { activeCustomer } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { demoAdminCredentials, publishedDemoCustomer } from "@/lib/demo-credentials";
import { demoLoginEnabled } from "@/lib/demo-login";
import { fromDbDate } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { loyaltyBalance } from "@/lib/loyalty";
import { stampsPerReward } from "@/lib/loyalty-rules";
import { reservationStatusLabel } from "@/lib/payment-labels";
import { privateMetadata } from "@/lib/seo";

export const metadata = { ...privateMetadata, title: "Můj účet" };
export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ registered?: string }> }) {
  const enabled = await getCapabilities();
  if (!enabled.accounts) notFound();
  const customer = await activeCustomer();
  if (!customer) {
    const { registered } = await searchParams;
    return <main className="reservation-page" id="obsah">
      <h1>Můj účet</h1>
      {registered === "1" && <p role="status" className="notice">Přihlaste se pomocí svého e-mailu a hesla.</p>}
      {demoLoginEnabled() && <DemoLoginButtons />}
      <LoginForm customer demo={demoAdminCredentials() ? publishedDemoCustomer : null} />
      <Link className="back-link" href="/account/register">Vytvořit účet</Link>
    </main>;
  }
  const [reservations, balance] = await Promise.all([db.reservation.findMany({
    where: { customerId: customer.id }, orderBy: [{ pickupDate: "desc" }, { createdAt: "desc" }], take: 50,
    select: { id: true, reference: true, status: true, pickupDate: true, windowStart: true, windowEnd: true,
      checkoutPayment: { select: { expiresAt: true } } },
  }), enabled.loyalty ? loyaltyBalance(db, customer.id) : null]);
  const filled = Math.min(stampsPerReward, Math.max(balance ?? 0, 0));
  return <main className="reservation-page" id="obsah">
    <h1>Můj účet</h1>
    <p>{customer.name}</p>
    {balance !== null && <section className="form-panel field-grid loyalty-card" aria-labelledby="loyalty-card">
      <div className="loyalty-heading">
        <h2 id="loyalty-card">Věrnostní karta</h2>
        <strong>{filled} / {stampsPerReward}</strong>
      </div>
      <div className="loyalty-stamps" aria-hidden="true">
        {Array.from({ length: stampsPerReward }, (_, index) => <span key={index} data-earned={index < filled} />)}
      </div>
      {balance >= stampsPerReward
        ? <p>Chléb zdarma můžete uplatnit při rezervaci.{balance >= 2 * stampsPerReward && <> Máte {balance} razítek.</>}</p>
        : <p>Za každý zaplacený a vyzvednutý chléb získáte razítko. Za deset razítek je jeden chléb zdarma.</p>}
      <Link className="back-link" href="/">Vybrat pečivo</Link>
    </section>}
    <section className="form-panel field-grid" aria-label="Moje rezervace">
      <h2>Moje rezervace</h2>
      {reservations.length ? <ul className="cart-lines">
        {reservations.map(order => <li key={order.id}>
          <div>
            <Link className="back-link" href={"/account/reservations/" + order.id}>
              {formatDate(fromDbDate(order.pickupDate))} · {order.reference}
            </Link>
            <small>{order.windowStart}–{order.windowEnd}</small>
          </div>
          <span>{reservationStatusLabel(order)}</span>
        </li>)}
      </ul> : <p>Rezervace vytvořené po přihlášení najdete tady.</p>}
      <Link className="back-link" href="/">Zpět na nabídku</Link>
    </section>
    <CustomerSignOut />
  </main>;
}
