import { notFound } from "next/navigation";
import { ReservationDetailsView } from "@/components/reservation-details";
import { reservationByToken } from "@/lib/bakery";
import { privateMetadata } from "@/lib/seo";
import { cancelReservation, resumePayment } from "./actions";

export const metadata = { ...privateMetadata, title: "Vaše rezervace" };
export const dynamic = "force-dynamic";

export default async function ReservationPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<{ payment?: string }>;
}) {
  const [{ token }, { payment }] = await Promise.all([params, searchParams]);
  const reservation = await reservationByToken(token);
  if (!reservation) notFound();
  return <ReservationDetailsView reservation={reservation} cancel={cancelReservation.bind(null, token)}
    resume={resumePayment.bind(null, token)} paymentReturn={payment === "return"} paymentError={payment === "unavailable"} />;
}
