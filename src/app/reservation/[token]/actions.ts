"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { changeStatus } from "@/lib/bakery";
import { DomainError, errors } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { clientKey, limit } from "@/lib/rate-limit";
import { hostedCheckout, paymentCookieName, paymentReturnPath } from "@/lib/payments";
import { siteUrl } from "@/lib/seo";

export async function cancelReservation(token: string) {
  const request = await headers();
  const id = requestId(request.get("x-request-id"));
  try {
    await operation(id, "reservation.guest_cancel", async () => {
      await limit("reservation.cancel", clientKey(request), 25, 600);
      if (!/^[\w-]{43}$/.test(token)) throw new DomainError("missing");
      await changeStatus({ id: "", token, target: "CANCELLED", allowLate: false });
    });
  } catch (error) {
    return errors[error instanceof DomainError ? error.code : "unavailable"] + " Kód podpory: " + id;
  }
  revalidatePath("/reservation/[token]", "page");
  revalidatePath("/account");
  return "";
}

export async function resumePayment(token: string) {
  const request = await headers();
  let url: string;
  try {
    const checkout = await operation(requestId(request.get("x-request-id")), "payment.resume", async () => {
      await limit("payment.resume", clientKey(request), 30, 600);
      return hostedCheckout(token);
    });
    (await cookies()).set(paymentCookieName(checkout.id), token, {
      httpOnly: true, secure: siteUrl.protocol === "https:", sameSite: "lax", path: paymentReturnPath, maxAge: 86400,
    });
    url = checkout.url;
  } catch {
    redirect("/reservation/" + encodeURIComponent(token) + "?payment=unavailable");
  }
  redirect(url);
}
