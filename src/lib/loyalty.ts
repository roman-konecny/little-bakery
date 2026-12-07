import type { Prisma } from "@prisma/client";
import { stampsPerReward } from "./loyalty-rules";

export async function loyaltyBalance(reader: Prisma.TransactionClient, customerId: string, now = new Date(), excludeReservationId?: string) {
  const [collected, redemptions] = await Promise.all([
    reader.reservationItem.aggregate({
      where: { loyaltyEligible: true, reservation: { customerId, status: "COLLECTED", paymentStatus: "PAID" } },
      _sum: { quantity: true, freeQuantity: true },
    }),
    reader.reservationItem.aggregate({
      where: {
        freeQuantity: { gt: 0 },
        reservation: {
          customerId,
          ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
          OR: [
            { status: { in: ["CONFIRMED", "READY", "COLLECTED", "NO_SHOW"] } },
            { status: "PENDING_PAYMENT", checkoutPayment: { is: { expiresAt: { gt: now }, status: "PENDING" } } },
          ],
        },
      },
      _sum: { freeQuantity: true },
    }),
  ]);
  return (collected._sum.quantity ?? 0) - (collected._sum.freeQuantity ?? 0) -
    (redemptions._sum.freeQuantity ?? 0) * stampsPerReward;
}
