"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activeCustomer } from "@/lib/auth";
import { changeStatus } from "@/lib/bakery";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { demoEmailSuffix } from "@/lib/demo-credentials";
import { DomainError, errors } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";
import { clientKey, limit } from "@/lib/rate-limit";
import { hashPassword, sign } from "@/lib/security";
import { resumePayment } from "@/app/reservation/[token]/actions";

const credentials = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)).refine(email => !email.endsWith(demoEmailSuffix)),
  password: z.string().min(12).max(128),
});

export async function registerCustomer(form: FormData) {
  const request = await headers();
  const id = requestId(request.get("x-request-id"));
  try {
    await operation(id, "account.register", async () => {
      if (!(await getCapabilities()).accounts) throw new DomainError("missing");
      await limit("customer.register", clientKey(request), 6, 900);
      const input = credentials.safeParse({
        name: form.get("name"), email: form.get("email"), password: form.get("password"),
      });
      if (!input.success) throw new DomainError("validation");
      const { name, email, password } = input.data;
      await db.customer.createMany({ data: { name, email, passwordHash: hashPassword(password) }, skipDuplicates: true });
    });
  } catch {
    redirect("/account/register?error=1");
  }
  redirect("/account?registered=1");
}

export async function cancelCustomerReservation(id: string) {
  const request = await headers();
  const support = requestId(request.get("x-request-id"));
  try {
    await operation(support, "reservation.account_cancel", async () => {
      const customer = await activeCustomer();
      if (!customer) throw new DomainError("unauthenticated");
      await changeStatus({ id, customerId: customer.id, target: "CANCELLED", allowLate: false });
    });
  } catch (error) {
    return errors[error instanceof DomainError ? error.code : "unavailable"] + " Kód podpory: " + support;
  }
  revalidatePath("/account");
  revalidatePath("/reservation/[token]", "page");
  return "";
}

export async function resumeCustomerPayment(id: string) {
  const customer = await activeCustomer();
  if (!customer) redirect("/account");
  const order = await db.reservation.findFirst({ where: { id, customerId: customer.id }, select: { idempotencyKey: true } });
  if (!order) redirect("/account");
  await resumePayment(sign("guest-token-v1", order.idempotencyKey));
}
