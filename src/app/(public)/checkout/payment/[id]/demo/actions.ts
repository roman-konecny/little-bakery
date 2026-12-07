"use server";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { completeDemoPayment, demoPaymentForToken, paymentCookieName, paymentIdPattern, paymentReturnPath } from "@/lib/payments";
import { operation, requestId } from "@/lib/observability";

export async function simulatePayment(id: string, form: FormData) {
  if (!paymentIdPattern.test(id)) notFound();
  const token = (await cookies()).get(paymentCookieName(id))?.value;
  const reservation = await demoPaymentForToken(id, token);
  if (!reservation?.checkoutPayment) notFound();
  const returnPath = paymentReturnPath + "/" + id;
  if (reservation.status !== "PENDING_PAYMENT" || reservation.checkoutPayment.expiresAt <= new Date()) redirect(returnPath);
  const outcome = form.get("outcome");
  if (outcome === "decline") redirect(returnPath + "/demo?declined=1");
  if (outcome !== "approve") notFound();
  try {
    await operation(requestId((await headers()).get("x-request-id")), "payment.demo_submit", () => completeDemoPayment(id, token));
  } catch {
    redirect(returnPath + "/demo?error=1");
  }
  redirect(returnPath);
}
