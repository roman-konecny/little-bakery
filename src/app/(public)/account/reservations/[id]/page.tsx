import { notFound, redirect } from "next/navigation";
import { ReservationDetailsView } from "@/components/reservation-details";
import { activeCustomer } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { privateMetadata } from "@/lib/seo";
import { cancelCustomerReservation, resumeCustomerPayment } from "../../actions";

export const metadata = { ...privateMetadata, title: "Vaše rezervace" };
export const dynamic = "force-dynamic";

export default async function AccountReservationPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getCapabilities()).accounts) notFound();
  const customer = await activeCustomer();
  if (!customer) redirect("/account");
  const { id } = await params;
  const reservation = await db.reservation.findFirst({
    where: { id, customerId: customer.id }, include: { items: true, checkoutPayment: true },
  });
  if (!reservation) notFound();
  return <ReservationDetailsView account reservation={reservation} cancel={cancelCustomerReservation.bind(null, id)}
    resume={resumeCustomerPayment.bind(null, id)} />;
}
