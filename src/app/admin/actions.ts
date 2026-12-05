"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { changeStatus, createReservation, fullSettingsSchema, markWindowReady, productSchema, recordPickupPayment, saveDailyCapacity, saveProduct, saveSettings } from "@/lib/bakery";
import { dateSchema, DomainError, errors, openingDaySchema, windowSchema } from "@/lib/domain";
import { operation, requestId } from "@/lib/observability";

const text = (form: FormData, key: string) => String(form.get(key) ?? "");
const dateFrom = (form: FormData) => dateSchema.safeParse(text(form, "date")).data;
const int = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(5000));

async function action(name: string, pathname: string, work: () => Promise<unknown>) {
  const id = requestId((await headers()).get("x-request-id"));
  const target = new URL(pathname, "https://little-bakery.invalid");
  try {
    await operation(id, name, async () => {
      await requireAdmin();
      await work();
    });
    revalidatePath(target.pathname);
    target.searchParams.set("success", "1");
  } catch (error) {
    if (error instanceof DomainError && error.code === "unauthenticated") redirect("/admin/login");
    target.searchParams.set("error", error instanceof DomainError ? error.code : "unavailable");
    target.searchParams.set("support", id);
  }
  redirect(target.pathname + target.search);
}

export type PickupResult = { message?: string; ok?: boolean };

async function pickupAction(name: string, work: () => Promise<string>): Promise<PickupResult> {
  const id = requestId((await headers()).get("x-request-id"));
  try {
    const message = await operation(id, name, async () => {
      await requireAdmin();
      return work();
    });
    revalidatePath("/admin/reservations");
    revalidatePath("/admin");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof DomainError && error.code === "unauthenticated") redirect("/admin/login");
    if (error instanceof DomainError) return { message: errors[error.code] };
    return { message: errors.unavailable + " Kód podpory: " + id };
  }
}

export async function phoneOrder(_: PickupResult, form: FormData) {
  return pickupAction("reservation.phone_submit", async () => {
    const items = [...form.entries()].filter(([key, value]) => key.startsWith("qty:") && value !== "" && value !== "0")
      .map(([key, value]) => ({ productId: key.slice(4), quantity: int.safeParse(value).data }));
    await createReservation({
      date: dateFrom(form), items, key: text(form, "key"), window: text(form, "window"), name: text(form, "name"),
      email: text(form, "email"), phone: text(form, "phone"),
    }, "PHONE");
    return "Telefonická rezervace byla přidána.";
  });
}

export async function updateStatus(_: PickupResult, form: FormData) {
  return pickupAction("reservation.status_update", async () => {
    const target = z.enum(["READY", "COLLECTED", "CANCELLED", "NO_SHOW", "PAID"]).safeParse(form.get("target"));
    if (!target.success) throw new DomainError("validation");
    if (target.data === "PAID") {
      await recordPickupPayment(text(form, "id"));
      return "Platba byla zaznamenána.";
    }
    await changeStatus({
      id: text(form, "id"), target: target.data, allowLate: form.get("allowLate") === "on",
      markPaid: form.get("markPaid") === "on",
    });
    return { READY: "Rezervace je připravená.", COLLECTED: "Vyzvednutí bylo zaznamenáno.", CANCELLED: "Rezervace byla zrušena.", NO_SHOW: "Rezervace byla označena jako nevyzvednutá." }[target.data];
  });
}

export async function bulkReady(_: PickupResult, form: FormData) {
  return pickupAction("reservation.bulk_ready", async () => {
    const date = dateFrom(form);
    const window = windowSchema.safeParse({ start: text(form, "start"), end: text(form, "end") });
    if (!date || !window.success) throw new DomainError("validation");
    await markWindowReady(date, window.data.start, window.data.end);
    return "Rezervace v tomto okně jsou připravené.";
  });
}

export async function updateDailyCapacity(form: FormData) {
  const date = dateFrom(form);
  const path = date ? "/admin?date=" + date + "&capacity=1" : "/admin";
  return action("capacity.updated", path, async () => {
    const reset = form.get("mode") === "default";
    const capacity = reset ? null : int.safeParse(text(form, "capacity")).data;
    if (!date || capacity === undefined) throw new DomainError("validation");
    await saveDailyCapacity(date, text(form, "productId"), capacity);
    revalidatePath("/admin/reservations");
    revalidatePath("/");
    revalidatePath("/checkout");
    revalidatePath("/pecivo/[slug]", "page");
  });
}

export async function updateProduct(form: FormData) {
  const id = text(form, "id");
  return action("catalog.product_updated", "/admin/products", async () => {
    const price = text(form, "price").replace(",", ".");
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(price)) throw new DomainError("validation");
    const result = productSchema.safeParse({
      name: text(form, "name"), slug: text(form, "slug"), category: text(form, "category"),
      description: text(form, "description"), photo: text(form, "photo"), photoAlt: text(form, "photoAlt"),
      price: Math.round(Number(price) * 100), dailyCapacity: int.safeParse(text(form, "dailyCapacity")).data,
      active: form.get("active") === "on",
    });
    if (!result.success) throw new DomainError("validation");
    await saveProduct(id, result.data);
  });
}

export async function updateSettings(form: FormData) {
  return action("settings.updated", "/admin/settings", async () => {
    const days = z.array(openingDaySchema).min(1).max(7).safeParse(form.getAll("day").map(Number));
    if (!days.success) throw new DomainError("validation");
    const week = days.data.sort((a, b) => a - b).map(day => {
      const starts = form.getAll("windowStart:" + day);
      const ends = form.getAll("windowEnd:" + day);
      if (starts.length !== ends.length) throw new DomainError("validation");
      const windows = starts.map((start, index) => {
        const end = ends[index];
        if (typeof start !== "string" || typeof end !== "string") throw new DomainError("validation");
        return { start, end };
      }).sort((a, b) => a.start.localeCompare(b.start));
      return { day, windows };
    });
    const result = fullSettingsSchema.safeParse({
      week, cutoffTime: text(form, "cutoffTime"),
      horizonDays: int.safeParse(text(form, "horizonDays")).data,
      email: text(form, "email"), phone: text(form, "phone"), street: text(form, "street"),
      city: text(form, "city"), postalCode: text(form, "postalCode"),
    });
    if (!result.success) throw new DomainError("validation");
    await saveSettings(result.data);
  });
}
