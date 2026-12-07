import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { CancelForm, CopyLink, RefreshPayment } from "@/app/reservation/[token]/controls";
import { Button } from "@/components/ui/button";
import { getSettings, type reservationByToken } from "@/lib/bakery";
import { cutoffFor, fromDbDate } from "@/lib/domain";
import { formatDate, money } from "@/lib/format";
import { itemTotal, orderTotal } from "@/lib/order-totals";
import { reservationStatusLabel } from "@/lib/payment-labels";

type ReservationDetails = NonNullable<Awaited<ReturnType<typeof reservationByToken>>>;

export async function ReservationDetailsView({ reservation, cancel, resume, paymentReturn, paymentError, account }: {
  reservation: ReservationDetails;
  cancel: () => Promise<string>;
  resume: () => Promise<void>;
  paymentReturn?: boolean;
  paymentError?: boolean;
  account?: boolean;
}) {
  const settings = await getSettings();
  const date = fromDbDate(reservation.pickupDate);
  const now = new Date();
  const payment = reservation.checkoutPayment;
  const pending = reservation.status === "PENDING_PAYMENT";
  const awaitingPayment = pending && !!payment && now < payment.expiresAt;
  const cancelled = reservation.status === "CANCELLED";
  const pickupConfirmed = !pending && !cancelled;
  const canCancel = awaitingPayment || (["CONFIRMED", "READY"].includes(reservation.status) &&
    now < reservation.cutoffAt && now < cutoffFor(date, settings));
  const total = orderTotal(reservation.items);
  const demo = payment?.provider === "DEMO";
  const paymentNote = payment?.status === "REFUNDED" ? (demo ? "Vrácení platby bylo simulováno." : "Platba byla vrácena.") :
    payment?.status === "REFUND_PENDING" ? "Vrácení platby se zpracovává." :
    reservation.paymentStatus === "PAID" ? (demo ? "Zaplaceno nanečisto." : payment ? "Zaplaceno kartou přes Stripe (test)." : "Zaplaceno.") :
    pickupConfirmed ? (total ? "Platba při vyzvednutí." : "Bez platby.") : "";
  return <main className="reservation-page" id="obsah">
    {pickupConfirmed && <CheckCircle2 size={32} color="#60724b" aria-hidden />}
    <h1>Vaše rezervace</h1>
    <p className="reservation-reference">{pickupConfirmed ? "Kód pro vyzvednutí" : "Kód rezervace"} <strong>{reservation.reference}</strong></p>
    <span className="status-tag" role={paymentReturn ? "status" : undefined}>{reservationStatusLabel(reservation)}</span>
    <div className="form-panel field-grid">
      <h2>Vyzvednutí</h2>
      <p>{formatDate(date)} · {reservation.windowStart}–{reservation.windowEnd}</p>
      {settings.street && settings.city && <p>{settings.street}, {settings.postalCode} {settings.city}</p>}
      <ul className="cart-lines w-full">{reservation.items.map(item => <li key={item.productId}>
        <div>{item.quantity}× {item.productName}{item.freeQuantity > 0 && <small>1 ks zdarma za razítka</small>}</div>
        <span>{money(itemTotal(item))}</span>
      </li>)}</ul>
      <p>Celkem <strong>{money(total)}</strong>.
        {paymentNote && <> {paymentNote}</>}</p>
      {paymentError && awaitingPayment && <p className="notice error" role="alert">Platbu teď nelze otevřít. Aktualizujte stav nebo zrušte rezervaci.</p>}
      {awaitingPayment && <>
        <p>Rezervaci potvrdíme po přijetí platby. Do té doby držíme vybrané pečivo.</p>
        <form action={resume}><Button type="submit">Pokračovat k platbě</Button></form>
        <RefreshPayment />
      </>}
      {!account && <><p>Uložte si odkaz pro kontrolu stavu rezervace.</p><CopyLink /></>}
      {canCancel && <CancelForm cancel={cancel} />}
    </div>
    <Link href={account ? "/account" : "/"} className="back-link">{account ? "Zpět na můj účet" : "Zpět na nabídku"}</Link>
  </main>;
}
