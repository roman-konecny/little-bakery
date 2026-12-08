import type { Prisma, ReservationSource } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { getCapabilities } from "./capabilities";
import { productionDeadlines } from "./production-batches";
import { demandRecommendations } from "./demand";
import {
  addDays, assertBookable, assertTransition, cutoffFor, dateInDb, dateSchema, defaultSchedule, DomainError, fromDbDate,
  localDate, orderSchema, pickupWindows, readPickupWeek, remaining, settingsSchema, windowsOn, type Transition,
} from "./domain";
import { loyaltyBalance } from "./loyalty";
import { earnsBreadStamp, stampsPerReward } from "./loyalty-rules";
import { log, span } from "./observability";
import { itemTotal, orderTotal, type PricedItem } from "./order-totals";
import { hash, sign } from "./security";
import { checkoutHoldMs, checkoutProvider, stripeMinimumMinor } from "./stripe-config";
import { expireCheckout, reconcileRefund } from "./stripe";
import { transaction } from "./transaction";

type Reader = Prisma.TransactionClient;
export const inProduction: Prisma.ReservationWhereInput = {
  OR: [{ status: { in: ["CONFIRMED", "READY", "COLLECTED", "NO_SHOW"] } }, { keepInProduction: true }],
};
function paymentHold(now: Date): Prisma.ReservationWhereInput {
  return { status: "PENDING_PAYMENT", checkoutPayment: { is: { expiresAt: { gt: now }, status: "PENDING" } } };
}
export function consumesCapacity(now = new Date()): Prisma.ReservationWhereInput {
  return { OR: [inProduction, paymentHold(now)] };
}
const productOrder = [{ position: "asc" }, { name: "asc" }] satisfies Prisma.ProductOrderByWithRelationInput[];

export async function getSettings(reader: Reader = db) {
  const saved = await reader.bakerySettings.findUnique({ where: { id: 1 } });
  return {
    ...settingsSchema.parse(saved ? { ...saved, week: readPickupWeek(saved.openingDays, saved.pickupWindows) } : defaultSchedule),
    email: saved?.email, phone: saved?.phone, street: saved?.street,
    city: saved?.city, postalCode: saved?.postalCode,
  };
}

async function reservedQuantities(reader: Reader, pickupDate: Date, filter = consumesCapacity()) {
  const reserved = await reader.reservationItem.groupBy({
    by: ["productId"],
    where: { reservation: { pickupDate, ...filter } },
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

async function dailyProduction(reader: Reader, pickupDate: Date) {
  const rows = await reader.dailyProduction.findMany({ where: { pickupDate } });
  return new Map(rows.map(row => [row.productId, row]));
}

export async function checkoutCapacityFits(reader: Reader, order: {
  id: string; pickupDate: Date; items: { productId: string; quantity: number }[];
}, now: Date) {
  const [products, reserved, overrides, plans] = await Promise.all([
    reader.product.findMany({ where: { id: { in: order.items.map(item => item.productId) }, active: true } }),
    reservedQuantities(reader, order.pickupDate, { AND: [consumesCapacity(now), { id: { not: order.id } }] }),
    capacityOverrides(reader, order.pickupDate), dailyProduction(reader, order.pickupDate),
  ]);
  return order.items.every(item => {
    const product = products.find(entry => entry.id === item.productId);
    return !!product && item.quantity <= remaining(overrides.get(product.id) ?? product.dailyCapacity,
      (reserved.get(product.id) ?? 0) + (plans.get(product.id)?.walkIn ?? 0));
  });
}

export async function catalog(date: string, now = new Date()) {
  return span("catalog.availability", async () => {
    const pickupDate = dateInDb(date);
    const [products, schedule, reserved, overrides, plans] = await Promise.all([
      db.product.findMany({ where: { active: true }, orderBy: productOrder }),
      getSettings(), reservedQuantities(db, pickupDate, consumesCapacity(now)), capacityOverrides(db, pickupDate), dailyProduction(db, pickupDate),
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
      available: bookable ? remaining(overrides.get(product.id) ?? product.dailyCapacity,
        (reserved.get(product.id) ?? 0) + (plans.get(product.id)?.walkIn ?? 0)) : 0,
    }));
  });
}

type BookingOptions = { customerId?: string; stripe?: boolean; rewardProductId?: string };

export async function createReservation(raw: unknown, source: Exclude<ReservationSource, "RECURRING">, options: BookingOptions = {}) {
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success || (source === "ONLINE" && (!parsed.data.email || !parsed.data.phone))) throw new DomainError("validation");
  const result = await transaction(tx => bookReservation(tx, parsed.data, source, undefined, options));
  if (!options.stripe) logBooking(result.rows, source);
  else if (result.rows) log("payment.hold_created", { count: 1 });
  return { token: result.token };
}

export async function bookReservation(
  tx: Reader, order: z.infer<typeof orderSchema>, source: ReservationSource, recurringScheduleId?: string, options: BookingOptions = {},
) {
  const items = [...order.items].sort((a, b) => a.productId.localeCompare(b.productId));
  const { key, ...values } = order;
  const idempotencyKey = sign("reservation-key", source + ":" + key);
  const requestHash = sign("reservation-input", JSON.stringify({ ...values, items, ...options }));
  const token = sign("guest-token-v1", idempotencyKey);
  const pickupDate = dateInDb(order.date);

  const previous = await tx.reservation.findUnique({ where: { idempotencyKey }, select: { requestHash: true } });
  if (previous) {
    if (previous.requestHash !== requestHash) throw new DomainError("conflict");
    return { token, rows: null };
  }
  const now = new Date();
  const enabled = options.customerId || options.stripe ? await getCapabilities(tx) : null;
  if (options.customerId && !enabled?.accounts) throw new DomainError("missing");
  const loyaltyCustomer = source === "ONLINE" && enabled?.loyalty ? options.customerId : undefined;
  if (options.rewardProductId && (!loyaltyCustomer || !items.some(item => item.productId === options.rewardProductId))) {
    throw new DomainError("loyalty_reward");
  }
  const [schedule, products, reserved, overrides, plans] = await Promise.all([
    getSettings(tx), tx.product.findMany({ where: { id: { in: items.map(item => item.productId) }, active: true } }),
    reservedQuantities(tx, pickupDate), capacityOverrides(tx, pickupDate), dailyProduction(tx, pickupDate),
  ]);
  assertBookable(order.date, schedule, now);
  const window = pickupWindows(order.date, schedule).find(candidate => candidate.id === order.window);
  if (!window) throw new DomainError("window");
  const rows = items.map(item => {
    const product = products.find(candidate => candidate.id === item.productId);
    if (!product) throw new DomainError("validation");
    if (item.quantity > remaining(overrides.get(product.id) ?? product.dailyCapacity,
      (reserved.get(item.productId) ?? 0) + (plans.get(item.productId)?.walkIn ?? 0))) {
      throw new DomainError("capacity");
    }
    const loyaltyEligible = !!loyaltyCustomer && earnsBreadStamp(product);
    const reward = options.rewardProductId === product.id;
    if (reward && !loyaltyEligible) throw new DomainError("loyalty_reward");
    return {
      productId: product.id, productName: product.name, quantity: item.quantity, unitPrice: product.price,
      loyaltyEligible, freeQuantity: reward ? 1 : 0,
    };
  });
  if (options.rewardProductId && loyaltyCustomer && await loyaltyBalance(tx, loyaltyCustomer, now) < stampsPerReward) {
    throw new DomainError("loyalty_reward");
  }
  const cutoffAt = cutoffFor(order.date, schedule);
  const bookedAt = new Date();
  if (bookedAt >= cutoffAt) throw new DomainError("cutoff");
  const amount = orderTotal(rows);
  const expiresAt = new Date(Math.floor((bookedAt.getTime() + checkoutHoldMs) / 1000) * 1000);
  const provider = options.stripe ? checkoutProvider() : null;
  if (options.stripe) {
    if (source !== "ONLINE" || !enabled?.stripe || !provider) throw new DomainError("stripe_unavailable");
    if (amount < stripeMinimumMinor || amount > 99_999_999) throw new DomainError("stripe_amount");
    if (expiresAt >= cutoffAt) throw new DomainError("stripe_cutoff");
  }
  await tx.reservation.create({ data: {
    reference: hash(token).slice(0, 10).toUpperCase(), tokenHash: hash(token), idempotencyKey, requestHash, pickupDate,
    windowStart: window.start, windowEnd: window.end, pickupEndsAt: window.endsAt, cutoffAt, source, recurringScheduleId,
    customerId: options.customerId,
    ...(provider ? { status: "PENDING_PAYMENT" as const, checkoutPayment: { create: { amount, expiresAt, provider } } } : {}),
    name: order.name, email: order.email || null, phone: order.phone || null,
    items: { createMany: { data: rows } },
  } });
  return { token, rows };
}

export function logBooking(rows: PricedItem[] | null, source: ReservationSource) {
  if (rows) log("reservation.created", {
    source, quantity: rows.reduce((sum, item) => sum + item.quantity, 0),
    value_minor: orderTotal(rows),
  });
}

export function reservationByToken(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return Promise.resolve(null);
  return db.reservation.findUnique({ where: { tokenHash: hash(token) }, include: { items: true, checkoutPayment: true } });
}

const countsTowardValue = ["CONFIRMED", "READY", "COLLECTED"];

function canPlanWalkIn(date: string, schedule: Awaited<ReturnType<typeof getSettings>>, now: Date) {
  return date >= localDate(now) && date <= addDays(localDate(now), schedule.horizonDays) &&
    pickupWindows(date, schedule).some(window => window.endsAt > now);
}

function canCloseProduction(
  date: string, schedule: Awaited<ReturnType<typeof getSettings>>, now: Date,
  orders: { pickupEndsAt: Date }[], hasPlan: boolean,
) {
  const ends = [...pickupWindows(date, schedule).map(window => window.endsAt), ...orders.map(order => order.pickupEndsAt)];
  return date <= localDate(now) && (ends.length > 0 || hasPlan) && ends.every(end => end <= now);
}

export async function production(date: string) {
  const pickupDate = dateInDb(date);
  return db.$transaction(async tx => {
    const now = new Date();
    const [products, reservations, schedule, overrides, actuals, holds] = await Promise.all([
      tx.product.findMany({ orderBy: productOrder, select: { id: true, name: true, active: true, dailyCapacity: true, price: true } }),
      tx.reservation.findMany({
        where: { pickupDate, ...inProduction },
        select: { windowStart: true, status: true, pickupEndsAt: true, items: {
          select: { productId: true, quantity: true, unitPrice: true, freeQuantity: true },
        } },
      }),
      getSettings(tx), capacityOverrides(tx, pickupDate), dailyProduction(tx, pickupDate),
      reservedQuantities(tx, pickupDate, paymentHold(now)),
    ]);
    const locked = now >= cutoffFor(date, schedule);
    const regularlyOpen = windowsOn(date, schedule).length > 0;
    const deadlines = productionDeadlines(reservations);
    const totals = new Map<string, number>();
    for (const deadline of deadlines) {
      for (const [productId, quantity] of deadline.quantities) {
        totals.set(productId, (totals.get(productId) ?? 0) + quantity);
      }
    }
    const collected = new Map<string, number>();
    let reservationValue = 0;
    for (const order of reservations) {
      for (const item of order.items) {
        if (countsTowardValue.includes(order.status)) reservationValue += itemTotal(item);
        if (order.status === "COLLECTED") collected.set(item.productId, (collected.get(item.productId) ?? 0) + item.quantity);
      }
    }
    const rows = products.filter(product => (product.active && regularlyOpen) || totals.has(product.id) || actuals.has(product.id))
      .map(product => {
        const reserved = totals.get(product.id) ?? 0;
        const actual = actuals.get(product.id);
        const walkIn = actual?.walkIn ?? 0;
        const override = overrides.get(product.id);
        const total = reserved + walkIn;
        const held = holds.get(product.id) ?? 0;
        return { ...product, reserved, walkIn, total, override, actual, held, collected: collected.get(product.id) ?? 0,
          remaining: product.active ? remaining(override ?? product.dailyCapacity, total + held) : 0 };
      });
    const editableWalkIn = canPlanWalkIn(date, schedule, now);
    const capacity = editableWalkIn && !locked ? rows.filter(row => row.active)
      .map(row => ({ ...row, defaultCapacity: row.dailyCapacity })) : [];
    const canClose = canCloseProduction(date, schedule, now, reservations, actuals.size > 0);
    const pending = reservations.some(order => order.status === "CONFIRMED" || order.status === "READY");
    const recommendations = editableWalkIn ? await demandRecommendations(tx, date) : null;
    return {
      rows, deadlines, locked, regularlyOpen, capacity, editableWalkIn, canClose, pending, recommendations, reservationValue,
      walkInValue: rows.reduce((sum, row) => sum + row.walkIn * row.price, 0),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export const dailyCapacitySchema = z.number().int().min(0).max(5000);

export async function saveDailyCapacity(date: string, productId: string, capacity: number | null) {
  if (!dateSchema.safeParse(date).success || (capacity !== null && !dailyCapacitySchema.safeParse(capacity).success)) {
    throw new DomainError("validation");
  }
  const pickupDate = dateInDb(date);
  await transaction(async tx => {
    const [schedule, product, reserved, plans] = await Promise.all([
      getSettings(tx),
      tx.product.findUnique({ where: { id: productId }, select: { dailyCapacity: true, active: true } }),
      reservedQuantities(tx, pickupDate),
      dailyProduction(tx, pickupDate),
    ]);
    const now = new Date();
    if (date < localDate(now) || !pickupWindows(date, schedule).length) throw new DomainError("date");
    if (now >= cutoffFor(date, schedule)) throw new DomainError("cutoff");
    if (!product?.active) throw new DomainError("missing");
    const limit = capacity ?? product.dailyCapacity;
    const booked = reserved.get(productId) ?? 0;
    if (limit < booked) throw new DomainError("capacity_below_reserved");
    if (limit < booked + (plans.get(productId)?.walkIn ?? 0)) throw new DomainError("capacity_below_plan");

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

export async function saveWalkInPlan(date: string, productId: string, quantity: number) {
  if (!dateSchema.safeParse(date).success || !dailyCapacitySchema.safeParse(quantity).success) throw new DomainError("validation");
  const pickupDate = dateInDb(date);
  await transaction(async tx => {
    const [schedule, product, overrides, reserved, current] = await Promise.all([
      getSettings(tx), tx.product.findUnique({ where: { id: productId } }), capacityOverrides(tx, pickupDate),
      reservedQuantities(tx, pickupDate), tx.dailyProduction.findUnique({ where: { productId_pickupDate: { productId, pickupDate } } }),
    ]);
    if (!canPlanWalkIn(date, schedule, new Date())) throw new DomainError("date");
    if (!product || (!product.active && (!current || quantity > current.walkIn))) throw new DomainError("missing");
    if (current?.actualProduced != null) throw new DomainError("status");
    if (quantity > remaining(overrides.get(productId) ?? product.dailyCapacity, reserved.get(productId) ?? 0)) {
      throw new DomainError("capacity_below_plan");
    }
    await tx.dailyProduction.upsert({
      where: { productId_pickupDate: { productId, pickupDate } },
      create: { productId, pickupDate, walkIn: quantity }, update: { walkIn: quantity },
    });
  });
}

const closingSchema = z.array(z.object({
  productId: z.string().min(1).max(40),
  actualProduced: dailyCapacitySchema,
  walkInSold: dailyCapacitySchema,
  unsold: dailyCapacitySchema,
})).min(1).max(200).refine(rows => new Set(rows.map(row => row.productId)).size === rows.length);

export async function saveClosing(date: string, input: unknown) {
  const parsed = closingSchema.safeParse(input);
  if (!dateSchema.safeParse(date).success || !parsed.success) throw new DomainError("validation");
  const pickupDate = dateInDb(date);
  await transaction(async tx => {
    const [schedule, orders, products, plans] = await Promise.all([
      getSettings(tx),
      tx.reservation.findMany({ where: { pickupDate, ...inProduction },
        select: { pickupEndsAt: true, status: true, items: { select: { productId: true, quantity: true } } } }),
      tx.product.findMany({ where: { id: { in: parsed.data.map(row => row.productId) } }, select: { id: true, active: true } }),
      dailyProduction(tx, pickupDate),
    ]);
    if (!canCloseProduction(date, schedule, new Date(), orders, plans.size > 0)) throw new DomainError("date");
    if (orders.some(order => order.status === "CONFIRMED" || order.status === "READY")) throw new DomainError("closing_pending");
    const items = orders.flatMap(order => order.items.map(item => ({ ...item, status: order.status })));
    for (const row of parsed.data) {
      const related = items.filter(item => item.productId === row.productId);
      if (!products.some(product => product.id === row.productId && (product.active || related.length || plans.has(row.productId)))) {
        throw new DomainError("missing");
      }
      const collected = related.reduce((sum, item) => sum + (item.status === "COLLECTED" ? item.quantity : 0), 0);
      if (row.actualProduced !== collected + row.walkInSold + row.unsold) throw new DomainError("closing_balance");
      const { productId, ...counts } = row;
      await tx.dailyProduction.upsert({
        where: { productId_pickupDate: { productId, pickupDate } },
        create: { productId, pickupDate, ...counts }, update: counts,
      });
    }
  });
  log("production.closed", { count: parsed.data.length });
}

export async function changeStatus(input: {
  id: string; token?: string; customerId?: string; target: Transition; allowLate: boolean; markPaid?: boolean;
}) {
  const result = await transaction(async tx => {
    const where = input.token ? { tokenHash: hash(input.token) } : { id: input.id };
    const reservation = await tx.reservation.findUnique({ where, include: { checkoutPayment: true } });
    if (!reservation || (input.customerId && reservation.customerId !== input.customerId)) throw new DomainError("missing");
    if (reservation.status === input.target) return false;
    const now = new Date();
    assertTransition(reservation.status, input.target, reservation.pickupEndsAt, now);
    const schedule = input.target === "CANCELLED" ? await getSettings(tx) : null;
    const late = !!schedule && reservation.status !== "PENDING_PAYMENT" &&
      (now >= reservation.cutoffAt || now >= cutoffFor(fromDbDate(reservation.pickupDate), schedule));
    if (late && !input.allowLate) throw new DomainError("cutoff");
    const refund = input.target === "CANCELLED" && reservation.checkoutPayment?.status === "PAID";
    if (refund) await tx.checkoutPayment.update({
      where: { reservationId: reservation.id }, data: { status: "REFUND_PENDING" },
    });
    await tx.reservation.update({
      where: { id: reservation.id },
      data: {
        status: input.target, keepInProduction: late,
        ...(refund ? { paymentStatus: "UNPAID" } : {}),
        ...(input.target === "COLLECTED" && input.markPaid ? { paymentStatus: "PAID" } : {}),
      },
    });
    return {
      source: reservation.source, late,
      refundId: refund ? reservation.checkoutPayment?.id : null,
      expiringSession: input.target === "CANCELLED" && reservation.status === "PENDING_PAYMENT" &&
        reservation.checkoutPayment?.provider === "STRIPE" ? reservation.checkoutPayment.sessionId : null,
    };
  });
  if (result) {
    const event = { CANCELLED: "reservation.cancelled", COLLECTED: "reservation.collected",
      NO_SHOW: "reservation.no_show", READY: "reservation.status_changed" }[input.target];
    log(event, { status: input.target, source: result.source, count: 1,
      ...(input.target === "CANCELLED" ? { outcome: result.late ? "retained_in_production" : "capacity_released" } : {}) });
  }
  if (result && result.refundId) await reconcileRefund(result.refundId).catch(() => {
    log("payment.refund_pending", { outcome: "retry_required" }, "warn");
  });
  if (result && result.expiringSession) await expireCheckout(result.expiringSession).catch(() => {
    log("payment.expire_failed", { outcome: "awaiting_webhook" }, "warn");
  });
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
      where: { productId: id, reservation: { ...consumesCapacity(), pickupDate: { gte: dateInDb(localDate()) } } },
      select: { quantity: true, reservation: { select: { pickupDate: true } } },
    });
    const quantities = new Map<string, number>();
    for (const item of bookings) {
      const date = fromDbDate(item.reservation.pickupDate);
      if (overriddenDates.has(date)) continue;
      quantities.set(date, (quantities.get(date) ?? 0) + item.quantity);
    }
    const counterPlans = await tx.dailyProduction.findMany({
      where: { productId: id, pickupDate: { gte: dateInDb(localDate()) }, walkIn: { gt: 0 } },
    });
    for (const plan of counterPlans) {
      const date = fromDbDate(plan.pickupDate);
      if (!overriddenDates.has(date)) quantities.set(date, (quantities.get(date) ?? 0) + plan.walkIn);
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
      where: { pickupDate: { gte: dateInDb(today) }, ...consumesCapacity(now) },
      include: { checkoutPayment: { select: { expiresAt: true } } },
    });
    const affected = existing.some(row => {
      const date = fromDbDate(row.pickupDate);
      return !pickupWindows(date, settings).some(window => window.start === row.windowStart && window.end === row.windowEnd) ||
        (row.status === "PENDING_PAYMENT" && !!row.checkoutPayment && cutoffFor(date, settings) <= row.checkoutPayment.expiresAt) ||
        (now >= cutoffFor(date, previous) && now < cutoffFor(date, settings));
    });
    if (affected) throw new DomainError("conflict");
    const plannedDays = await tx.dailyProduction.findMany({
      where: { pickupDate: { gte: dateInDb(today) }, walkIn: { gt: 0 }, actualProduced: null },
      select: { pickupDate: true }, distinct: ["pickupDate"],
    });
    if (plannedDays.some(row => !pickupWindows(fromDbDate(row.pickupDate), settings).length)) throw new DomainError("conflict");
    // Prevent a configuration change from reopening a day whose production cutoff already passed.
    if ([today, addDays(today, 1)].some(date =>
      now >= cutoffFor(date, previous) && now < cutoffFor(date, settings))) throw new DomainError("cutoff");
    const { week, ...fields } = settings;
    const data = { ...fields, openingDays: week.map(day => day.day), pickupWindows: week };
    await tx.bakerySettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  });
}
