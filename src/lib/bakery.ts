import type { Prisma, ReservationSource } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { productionDeadlines } from "./production-batches";
import {
  addDays, assertBookable, assertTransition, cutoffFor, dateInDb, dateSchema, defaultSchedule, DomainError, fromDbDate,
  localDate, orderSchema, pickupWindows, readPickupWeek, remaining, settingsSchema, windowsOn, type Transition,
} from "./domain";
import { log, span } from "./observability";
import { hash, sign } from "./security";
import { transaction } from "./transaction";

type Reader = Prisma.TransactionClient;
export const inProduction: Prisma.ReservationWhereInput = {
  OR: [{ status: { not: "CANCELLED" } }, { keepInProduction: true }],
};
const productOrder = [{ position: "asc" }, { name: "asc" }] satisfies Prisma.ProductOrderByWithRelationInput[];

export async function getSettings(reader: Reader = db) {
  const saved = await reader.bakerySettings.findUnique({ where: { id: 1 } });
  return {
    ...settingsSchema.parse(saved ? { ...saved, week: readPickupWeek(saved.openingDays, saved.pickupWindows) } : defaultSchedule),
    email: saved?.email, phone: saved?.phone, street: saved?.street,
    city: saved?.city, postalCode: saved?.postalCode,
  };
}

async function reservedQuantities(reader: Reader, pickupDate: Date) {
  const reserved = await reader.reservationItem.groupBy({
    by: ["productId"],
    where: { reservation: { pickupDate, ...inProduction } },
    _sum: { quantity: true },
  });
  return new Map(reserved.map(row => [row.productId, row._sum.quantity ?? 0]));
}

async function capacityOverrides(reader: Reader, pickupDate: Date) {
  const rows = await reader.dailyProductCapacity.findMany({
    where: { pickupDate }, select: { productId: true, capacity: true },
  });
  return new Map(rows.map(row => [row.productId, row.capacity]));
}

export async function catalog(date: string, now = new Date()) {
  return span("catalog.availability", async () => {
    const pickupDate = dateInDb(date);
    const [products, schedule, reserved, overrides] = await Promise.all([
      db.product.findMany({ where: { active: true }, orderBy: productOrder }),
      getSettings(), reservedQuantities(db, pickupDate), capacityOverrides(db, pickupDate),
    ]);
    let bookable = true;
    try {
      assertBookable(date, schedule, now);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      bookable = false;
    }
    return products.map(product => ({
      ...product,
      available: bookable ? remaining(overrides.get(product.id) ?? product.dailyCapacity, reserved.get(product.id) ?? 0) : 0,
    }));
  });
}

export async function createReservation(raw: unknown, source: ReservationSource) {
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success || (source === "ONLINE" && !parsed.data.email)) throw new DomainError("validation");
  const order = parsed.data;
  const items = [...order.items].sort((a, b) => a.productId.localeCompare(b.productId));
  const { key, ...values } = order;
  const idempotencyKey = sign("reservation-key", source + ":" + key);
  const requestHash = sign("reservation-input", JSON.stringify({ ...values, items }));
  const token = sign("guest-token-v1", idempotencyKey);
  const pickupDate = dateInDb(order.date);

  const result = await transaction(async tx => {
    const previous = await tx.reservation.findUnique({ where: { idempotencyKey }, select: { requestHash: true } });
    if (previous) {
      if (previous.requestHash !== requestHash) throw new DomainError("conflict");
      return null;
    }
    const now = new Date();
    const [schedule, products, reserved, overrides] = await Promise.all([
      getSettings(tx), tx.product.findMany({ where: { id: { in: items.map(item => item.productId) }, active: true } }),
      reservedQuantities(tx, pickupDate), capacityOverrides(tx, pickupDate),
    ]);
    assertBookable(order.date, schedule, now);
    const window = pickupWindows(order.date, schedule).find(candidate => candidate.id === order.window);
    if (!window) throw new DomainError("window");
    const rows = items.map(item => {
      const product = products.find(candidate => candidate.id === item.productId);
      if (!product) throw new DomainError("validation");
      if (item.quantity > remaining(overrides.get(product.id) ?? product.dailyCapacity, reserved.get(item.productId) ?? 0)) {
        throw new DomainError("capacity");
      }
      return { productId: product.id, productName: product.name, quantity: item.quantity, unitPrice: product.price };
    });
    const cutoffAt = cutoffFor(order.date, schedule);
    if (new Date() >= cutoffAt) throw new DomainError("cutoff");
    await tx.reservation.create({ data: {
      reference: hash(token).slice(0, 10).toUpperCase(), tokenHash: hash(token), idempotencyKey, requestHash, pickupDate,
      windowStart: window.start, windowEnd: window.end, pickupEndsAt: window.endsAt, cutoffAt, source,
      name: order.name, email: order.email || null, phone: order.phone || null,
      items: { createMany: { data: rows } },
    } });
    return rows;
  });
  if (result) log("reservation.created", {
    source, quantity: result.reduce((sum, item) => sum + item.quantity, 0),
    value_minor: result.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
  });
  return { token };
}

export function reservationByToken(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return Promise.resolve(null);
  return db.reservation.findUnique({ where: { tokenHash: hash(token) }, include: { items: true } });
}

export async function production(date: string) {
  const pickupDate = dateInDb(date);
  return db.$transaction(async tx => {
    const [products, reservations, schedule, overrides] = await Promise.all([
      tx.product.findMany({ orderBy: productOrder, select: { id: true, name: true, active: true, dailyCapacity: true } }),
      tx.reservation.findMany({
        where: { pickupDate, ...inProduction },
        select: { windowStart: true, items: { select: { productId: true, quantity: true } } },
      }),
      getSettings(tx), capacityOverrides(tx, pickupDate),
    ]);
    const now = new Date();
    const locked = now >= cutoffFor(date, schedule);
    const regularlyOpen = windowsOn(date, schedule).length > 0;
    const deadlines = productionDeadlines(reservations);
    const totals = new Map<string, number>();
    for (const deadline of deadlines) {
      for (const [productId, quantity] of deadline.quantities) {
        totals.set(productId, (totals.get(productId) ?? 0) + quantity);
      }
    }
    const rows = products.filter(product => totals.has(product.id))
      .map(product => ({ ...product, total: totals.get(product.id)! }));
    const editableCapacity = !locked && date >= localDate(now) && pickupWindows(date, schedule).length > 0;
    const capacity = editableCapacity ? products.filter(product => product.active).map(product => ({
      id: product.id,
      name: product.name,
      defaultCapacity: product.dailyCapacity,
      override: overrides.get(product.id),
      reserved: totals.get(product.id) ?? 0,
    })) : [];
    return { rows, deadlines, locked, regularlyOpen, capacity };
  }, { isolationLevel: "RepeatableRead" });
}

export const dailyCapacitySchema = z.number().int().min(0).max(5000);

export async function saveDailyCapacity(date: string, productId: string, capacity: number | null) {
  if (!dateSchema.safeParse(date).success || (capacity !== null && !dailyCapacitySchema.safeParse(capacity).success)) {
    throw new DomainError("validation");
  }
  const pickupDate = dateInDb(date);
  await transaction(async tx => {
    const [schedule, product, reserved] = await Promise.all([
      getSettings(tx),
      tx.product.findUnique({ where: { id: productId }, select: { dailyCapacity: true, active: true } }),
      reservedQuantities(tx, pickupDate),
    ]);
    const now = new Date();
    if (date < localDate(now) || !pickupWindows(date, schedule).length) throw new DomainError("date");
    if (now >= cutoffFor(date, schedule)) throw new DomainError("cutoff");
    if (!product?.active) throw new DomainError("missing");
    if ((capacity ?? product.dailyCapacity) < (reserved.get(productId) ?? 0)) throw new DomainError("capacity_below_reserved");

    if (capacity === null) {
      await tx.dailyProductCapacity.deleteMany({ where: { productId, pickupDate } });
    } else {
      await tx.dailyProductCapacity.upsert({
        where: { productId_pickupDate: { productId, pickupDate } },
        create: { productId, pickupDate, capacity }, update: { capacity },
      });
    }
  });
}

export async function changeStatus(input: {
  id: string; token?: string; target: Transition; allowLate: boolean; markPaid?: boolean;
}) {
  const result = await transaction(async tx => {
    const where = input.token ? { tokenHash: hash(input.token) } : { id: input.id };
    const reservation = await tx.reservation.findUnique({ where });
    if (!reservation) throw new DomainError("missing");
    if (reservation.status === input.target) return false;
    const now = new Date();
    assertTransition(reservation.status, input.target, reservation.pickupEndsAt, now);
    const schedule = input.target === "CANCELLED" ? await getSettings(tx) : null;
    const late = !!schedule && (now >= reservation.cutoffAt || now >= cutoffFor(fromDbDate(reservation.pickupDate), schedule));
    if (late && !input.allowLate) throw new DomainError("cutoff");
    await tx.reservation.update({
      where: { id: reservation.id },
      data: {
        status: input.target, keepInProduction: late,
        ...(input.target === "COLLECTED" && input.markPaid ? { paymentStatus: "PAID" } : {}),
      },
    });
    return true;
  });
  if (result) log(input.target === "CANCELLED" ? "reservation.cancelled" : "reservation.status_changed", { status: input.target });
}

export async function markWindowReady(date: string, windowStart: string, windowEnd: string) {
  const result = await db.reservation.updateMany({
    where: { pickupDate: dateInDb(date), status: "CONFIRMED", windowStart, windowEnd },
    data: { status: "READY" },
  });
  log("reservation.status_changed", { status: "READY", count: result.count });
}

export async function recordPickupPayment(id: string) {
  const recorded = await transaction(async tx => {
    const reservation = await tx.reservation.findUnique({
      where: { id }, select: { status: true, paymentStatus: true },
    });
    if (!reservation || reservation.status !== "COLLECTED") throw new DomainError("status");
    if (reservation.paymentStatus === "PAID") return false;
    await tx.reservation.update({ where: { id }, data: { paymentStatus: "PAID" } });
    return true;
  });
  if (recorded) log("reservation.payment_recorded", { count: 1 });
}

export const productSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(8).max(600),
  category: z.string().trim().min(2).max(40),
  photo: z.string().max(120).regex(/^$|^\/products\/[a-z0-9-]+\.(?:webp|jpg|png)$/),
  photoAlt: z.string().trim().max(150),
  price: z.number().int().min(0).max(10000000),
  dailyCapacity: dailyCapacitySchema,
  active: z.boolean(),
}).refine(product => !product.photo || product.photoAlt.length > 0);

export async function saveProduct(id: string, product: z.infer<typeof productSchema>) {
  await transaction(async tx => {
    const slug = await tx.product.findUnique({ where: { slug: product.slug }, select: { id: true } });
    if (slug && slug.id !== id) throw new DomainError("conflict");
    if (!id) {
      await tx.product.create({ data: product });
      return;
    }
    const previous = await tx.product.findUnique({
      where: { id }, select: { slug: true, capacityOverrides: { select: { pickupDate: true } } },
    });
    if (!previous) throw new DomainError("missing");
    if (previous.slug !== product.slug) throw new DomainError("validation");
    const overriddenDates = new Set(previous.capacityOverrides.map(override => fromDbDate(override.pickupDate)));
    const bookings = await tx.reservationItem.findMany({
      where: { productId: id, reservation: { ...inProduction, pickupDate: { gte: dateInDb(localDate()) } } },
      select: { quantity: true, reservation: { select: { pickupDate: true } } },
    });
    const quantities = new Map<string, number>();
    for (const item of bookings) {
      const date = fromDbDate(item.reservation.pickupDate);
      if (overriddenDates.has(date)) continue;
      quantities.set(date, (quantities.get(date) ?? 0) + item.quantity);
    }
    if ([...quantities.values()].some(quantity => quantity > product.dailyCapacity)) throw new DomainError("capacity");
    await tx.product.update({ where: { id }, data: product });
  });
}

export const fullSettingsSchema = settingsSchema.extend({
  email: z.string().trim().max(254).refine(value => !value || z.email().safeParse(value).success),
  phone: z.string().trim().max(32).regex(/^(?:[+\d][\d ()-]{5,31})?$/),
  street: z.string().trim().max(120),
  city: z.string().trim().max(100),
  postalCode: z.string().trim().max(15),
});

export async function saveSettings(settings: z.infer<typeof fullSettingsSchema>) {
  await transaction(async tx => {
    const now = new Date();
    const today = localDate(now);
    const previous = await getSettings(tx);
    const existing = await tx.reservation.findMany({
      where: { pickupDate: { gte: dateInDb(today) }, ...inProduction },
    });
    const affected = existing.some(row => {
      const date = fromDbDate(row.pickupDate);
      return !pickupWindows(date, settings).some(window => window.start === row.windowStart && window.end === row.windowEnd) ||
        (now >= cutoffFor(date, previous) && now < cutoffFor(date, settings));
    });
    if (affected) throw new DomainError("conflict");
    // Prevent a configuration change from reopening a day whose production cutoff already passed.
    if ([today, addDays(today, 1)].some(date =>
      now >= cutoffFor(date, previous) && now < cutoffFor(date, settings))) throw new DomainError("cutoff");
    const { week, ...fields } = settings;
    const data = { ...fields, openingDays: week.map(day => day.day), pickupWindows: week };
    await tx.bakerySettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  });
}
