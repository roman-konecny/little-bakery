import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/format";
import { demoPaymentForToken, paymentCookieName, paymentIdPattern, paymentReturnPath } from "@/lib/payments";
import { privateMetadata } from "@/lib/seo";
import { simulatePayment } from "./actions";

export const metadata = { ...privateMetadata, title: "Simulace platby" };

export default async function DemoPaymentPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ declined?: string; error?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!paymentIdPattern.test(id)) notFound();
  const token = (await cookies()).get(paymentCookieName(id))?.value;
  const reservation = await demoPaymentForToken(id, token);
  if (!reservation?.checkoutPayment) notFound();
  const returnPath = paymentReturnPath + "/" + id;
  if (reservation.status !== "PENDING_PAYMENT" || reservation.checkoutPayment.expiresAt <= new Date()) redirect(returnPath);
  return <main className="reservation-page" id="obsah">
    <h1>Simulace platby</h1>
    <form className="form-panel field-grid" action={simulatePayment.bind(null, id)}>
      <p>Jde o demo rezervace. Nezadáváte údaje o kartě a nic se vám nestrhne.</p>
      <p>Částka <strong>{money(reservation.checkoutPayment.amount)}</strong></p>
      {query.declined === "1" && <p className="notice error" role="alert">Platba byla nanečisto zamítnuta. Můžete to zkusit znovu.</p>}
      {query.error === "1" && <p className="notice error" role="alert">Simulaci se nepodařilo dokončit. Zkuste to znovu.</p>}
      <Button type="submit" name="outcome" value="approve">Simulovat úspěšnou platbu</Button>
      <Button className="secondary" type="submit" name="outcome" value="decline">Simulovat zamítnutí</Button>
    </form>
    <Link className="back-link" href={returnPath}>Zpět k rezervaci</Link>
  </main>;
}
