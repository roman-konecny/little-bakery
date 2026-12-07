import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { reservationByToken } from "@/lib/bakery";
import { paymentCookieName, paymentIdPattern } from "@/lib/payments";
import { privateMetadata } from "@/lib/seo";

export const metadata = { ...privateMetadata, title: "Platba kartou" };

export default async function PaymentReturn({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (paymentIdPattern.test(id)) {
    const token = (await cookies()).get(paymentCookieName(id))?.value;
    const reservation = token ? await reservationByToken(token) : null;
    if (reservation?.checkoutPayment?.id === id) redirect("/reservation/" + token + "?payment=return");
  }
  return <main className="shell public-main" id="obsah">
    <h1>Platba kartou</h1>
    <p>Stav platby najdete na soukromém odkazu rezervace nebo ve svém účtu, pokud jste rezervovali po přihlášení.</p>
    <Link className="back-link" href="/">Zpět na nabídku</Link>
  </main>;
}
