"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { changeStatus } from "@/lib/bakery";
import { DomainError, errors } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { clientKey, limit } from "@/lib/rate-limit";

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
  return "";
}
