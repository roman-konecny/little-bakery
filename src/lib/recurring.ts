import type { RecurringStatus } from "@prisma/client";
import { z } from "zod";
import { bookReservation, getSettings, logBooking } from "./bakery";
import { requireCapability } from "./capabilities";
import { addDays, cutoffFor, dateInDb, dateSchema, DomainError, fromDbDate, localDate, type Schedule } from "./domain";
import { log } from "./observability";
import { transaction } from "./transaction";

const originSelect = {
  id: true, pickupDate: true, windowStart: true, windowEnd: true, status: true, source: true,
  name: true, email: true, phone: true, items: { select: { productId: true, productName: true, quantity: true } },
} as const;
const includesOrigin = { originReservation: { select: originSelect } } as const;

function upcomingDates(origin: string, schedule: Schedule, now = new Date()) {
  const latest = addDays(localDate(now), schedule.horizonDays);
  let date = addDays(origin, 7);
  // Jump whole weeks from the original weekday to keep very old templates bounded.
  const weeksBehind = Math.floor((dateInDb(localDate(now)).getTime() - dateInDb(date).getTime()) / 604_800_000);
  if (weeksBehind > 0) date = addDays(date, weeksBehind * 7);
  const dates: string[] = [];
  for (; date <= latest; date = addDays(date, 7)) {
    if (now < cutoffFor(date, schedule)) dates.push(date);
  }
  return dates;
}

export async function recurringOverview(originId: string) {
  return transaction(async tx => {
    await requireCapability("recurring", tx);
    const [settings, schedules, origin] = await Promise.all([
      getSettings(tx),
      tx.recurringSchedule.findMany({
        where: { status: { not: "CANCELLED" } },
        include: { ...includesOrigin, occurrences: { where: { pickupDate: { gte: dateInDb(localDate()) } },
          select: { pickupDate: true, status: true }, orderBy: { pickupDate: "asc" } } },
        orderBy: { id: "desc" },
      }),
      originId ? tx.reservation.findFirst({ where: {
        id: originId, recurringOrigin: null, source: { not: "RECURRING" }, status: { in: ["CONFIRMED", "READY", "COLLECTED"] },
      }, select: originSelect }) : null,
    ]);
    return { origin, schedules: schedules.map(schedule => {
      const booked = new Set(schedule.occurrences.map(order => fromDbDate(order.pickupDate)));
      const skipped = schedule.skippedDates.filter(date => date >= localDate());
      const availableDates = upcomingDates(fromDbDate(schedule.originReservation.pickupDate), settings)
        .filter(date => !booked.has(date) && !skipped.includes(date));
      return { ...schedule, skipped, availableDates };
    }) };
  });
}

export async function startRecurring(originId: string) {
  const created = await transaction(async tx => {
    await requireCapability("recurring", tx);
    const origin = await tx.reservation.findUnique({
      where: { id: originId }, select: { status: true, source: true, recurringOrigin: { select: { id: true } } },
    });
    if (!origin || origin.source === "RECURRING" || !["CONFIRMED", "READY", "COLLECTED"].includes(origin.status)) {
      throw new DomainError("missing");
    }
    if (origin.recurringOrigin) return false;
    await tx.recurringSchedule.create({ data: { originReservationId: originId } });
    return true;
  });
  if (created) log("recurring.created", { count: 1 });
}

export async function setRecurringStatus(id: string, status: RecurringStatus) {
  const changed = await transaction(async tx => {
    await requireCapability("recurring", tx);
    const schedule = await tx.recurringSchedule.findUnique({ where: { id }, select: { status: true } });
    if (!schedule) throw new DomainError("missing");
    if (schedule.status === status) return false;
    if (schedule.status === "CANCELLED") throw new DomainError("status");
    await tx.recurringSchedule.update({ where: { id }, data: { status } });
    return true;
  });
  if (changed) log("recurring.status_changed", { status, count: 1 });
}

export async function skipRecurringDate(id: string, date: string) {
  if (!dateSchema.safeParse(date).success) throw new DomainError("validation");
  const changed = await transaction(async tx => {
    await requireCapability("recurring", tx);
    const [schedule, settings, booked] = await Promise.all([
      tx.recurringSchedule.findUnique({ where: { id }, include: includesOrigin }),
      getSettings(tx),
      tx.reservation.findUnique({ where: { recurringScheduleId_pickupDate: { recurringScheduleId: id, pickupDate: dateInDb(date) } } }),
    ]);
    if (!schedule || schedule.status !== "ACTIVE") throw new DomainError("status");
    if (booked) throw new DomainError("conflict");
    if (!upcomingDates(fromDbDate(schedule.originReservation.pickupDate), settings).includes(date)) throw new DomainError("date");
    const today = localDate();
    const skippedDates = schedule.skippedDates.filter(skipped => skipped >= today);
    if (skippedDates.includes(date)) return false;
    await tx.recurringSchedule.update({ where: { id }, data: { skippedDates: [...skippedDates, date] } });
    return true;
  });
  if (changed) log("recurring.skipped", { count: 1 });
}

export async function fillRecurring(id: string) {
  const dates = await transaction(async tx => {
    await requireCapability("recurring", tx);
    const [schedule, settings] = await Promise.all([
      tx.recurringSchedule.findUnique({ where: { id }, include: includesOrigin }), getSettings(tx),
    ]);
    if (!schedule || schedule.status !== "ACTIVE") throw new DomainError("status");
    return upcomingDates(fromDbDate(schedule.originReservation.pickupDate), settings);
  });
  const conflicts: string[] = [];
  let count = 0;
  for (const date of dates) {
    try {
      const rows = await transaction(async tx => {
        await requireCapability("recurring", tx);
        const [schedule, existing] = await Promise.all([
          tx.recurringSchedule.findUnique({ where: { id }, include: includesOrigin }),
          tx.reservation.findUnique({ where: { recurringScheduleId_pickupDate: { recurringScheduleId: id, pickupDate: dateInDb(date) } } }),
        ]);
        if (!schedule || schedule.status !== "ACTIVE" || schedule.skippedDates.includes(date) || existing) return null;
        const source = schedule.originReservation;
        const order = {
          key: id + "/" + date, date, window: source.windowStart + "–" + source.windowEnd,
          name: source.name, email: source.email ?? "", phone: source.phone ?? "", items: source.items.map(({ productId, quantity }) => ({ productId, quantity })),
        };
        return (await bookReservation(tx, order, "RECURRING", id)).rows;
      });
      logBooking(rows, "RECURRING");
      if (rows) count++;
    } catch (error) {
      if (!(error instanceof DomainError) || !["capacity", "date", "window", "cutoff", "validation", "conflict"].includes(error.code)) throw error;
      conflicts.push(date);
      log("recurring.conflict", { error_code: error.code, count: 1 });
    }
  }
  log("recurring.filled", { count, outcome: conflicts.length ? "with_conflicts" : "success" });
  return { count, conflicts };
}

export const recurringIdSchema = z.string().regex(/^[a-z0-9]{1,40}$/);
