import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { getSettings, reservationByToken } from "@/lib/bakery";
import { cutoffFor, fromDbDate, statusLabels } from "@/lib/domain";
import { formatDate, money } from "@/lib/format";
import { privateMetadata } from "@/lib/seo";
import { cancelReservation } from "./actions";
import { CancelForm, CopyLink } from "./controls";

export const metadata = { ...privateMetadata, title: "Vaše rezervace" };
export const dynamic = "force-dynamic";

export default async function ReservationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reservation = await reservationByToken(token);
  if (!reservation) notFound();
  const settings = await getSettings();
  const date = fromDbDate(reservation.pickupDate);
  const now = new Date();
  const canCancel = ["CONFIRMED", "READY"].includes(reservation.status) && now < reservation.cutoffAt && now < cutoffFor(date, settings);
  return <main className="reservation-page" id="obsah">
    <CheckCircle2 size={32} color="#60724b" aria-hidden />
    <h1>Vaše rezervace</h1>
    <p className="reservation-reference">Kód pro vyzvednutí <strong>{reservation.reference}</strong></p>
    <span className="status-tag">{statusLabels[reservation.status]}</span>
    <div className="form-panel field-grid">
      <h2>Vyzvednutí</h2>
      <p>{formatDate(date)} · {reservation.windowStart}–{reservation.windowEnd}</p>
      {settings.street && settings.city && <p>{settings.street}, {settings.postalCode} {settings.city}</p>}
      <ul className="cart-lines w-full">{reservation.items.map(item => <li key={item.productId}>
        <div>{item.quantity}× {item.productName}</div><span>{money(item.quantity * item.unitPrice)}</span>
      </li>)}</ul>
      <p>Celkem <strong>{money(reservation.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0))}</strong>.
        {reservation.status !== "CANCELLED" && (reservation.paymentStatus === "PAID" ? " Zaplaceno." : " Platba při vyzvednutí.")}</p>
      <p>Uložte si odkaz pro kontrolu stavu rezervace.</p>
      <CopyLink />
      {canCancel && <CancelForm cancel={cancelReservation.bind(null, token)} />}
    </div>
    <Link href="/" className="back-link">Zpět na nabídku</Link>
  </main>;
}
