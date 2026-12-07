import { statusLabels, type Status } from "./domain";

export function reservationStatusLabel(reservation: { status: Status; checkoutPayment?: { expiresAt: Date } | null }) {
  if (reservation.status === "PENDING_PAYMENT" && reservation.checkoutPayment && reservation.checkoutPayment.expiresAt <= new Date()) {
    return "Platba vypršela";
  }
  return statusLabels[reservation.status];
}
