import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

export const TIME_ZONE = "Europe/Prague";
export const dateSchema = z.iso.date();
export const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const windowSchema = z.object({ start: timeSchema, end: timeSchema }).refine(window => window.start < window.end);
export const MAX_PICKUP_WINDOWS = 12;
export const windowsSchema = z.array(windowSchema).min(1).max(MAX_PICKUP_WINDOWS).refine(windows =>
  windows.every((window, index) => !index || windows[index - 1].end <= window.start));
export type PickupWindow = z.infer<typeof windowSchema>;
export const openingDaySchema = z.number().int().min(1).max(7);
export const weeklyPickupSchema = z.array(z.object({ day: openingDaySchema, windows: windowsSchema }))
  .min(1).max(7).refine(week => new Set(week.map(day => day.day)).size === week.length);
export type PickupWeek = z.infer<typeof weeklyPickupSchema>;
export const WEEKDAYS = ["Pondělí", "Úterý", "Středa", "Čtvrtek", "Pátek", "Sobota", "Neděle"];

export const settingsSchema = z.object({
  week: weeklyPickupSchema,
  cutoffTime: timeSchema,
  horizonDays: z.number().int().min(1).max(60),
});
export type Schedule = z.infer<typeof settingsSchema>;

export const defaultSchedule: Schedule = {
  week: [2, 3, 4, 5, 6].map(day => ({
    day, windows: [{ start: "07:30", end: "10:00" }, { start: "10:00", end: "12:00" }],
  })),
  cutoffTime: "17:00",
  horizonDays: 14,
};

export const errors = {
  validation: "Zkontrolujte zadané údaje.",
  date: "Na tento den nelze objednat.",
  window: "Tento čas vyzvednutí už není k dispozici.",
  cutoff: "Rezervace na tento den už jsou uzavřené.",
  capacity: "Požadované množství už není k dispozici. Upravte prosím počet kusů.",
  capacity_below_reserved: "Limit musí pokrýt už rezervované kusy.",
  capacity_below_plan: "Kapacita musí pokrýt rezervace i plán pro pult.",
  closing_pending: "Nejdřív v Rezervacích dokončete výdej nebo označte nevyzvednuté objednávky.",
  closing_balance: "U každého vyplněného pečiva musí upečené kusy odpovídat součtu vydaných rezervací, prodeje u pultu a zbylých kusů.",
  conflict: "Údaje se mezitím změnily. Zkuste to znovu.",
  status: "Tento krok teď nelze provést.",
  missing: "Záznam nebyl nalezen.",
  rate_limit: "Příliš mnoho pokusů. Zkuste to za chvíli.",
  unauthenticated: "Přihlaste se znovu.",
  unavailable: "Něco se nepodařilo. Zkuste to prosím znovu.",
  stripe_config: "Nejdřív nastavte testovací klíč Stripe a podpisový klíč webhooku.",
  stripe_unavailable: "Platba kartou teď není dostupná. Můžete zkusit platbu při vyzvednutí.",
  stripe_expired: "Čas pro platbu vypršel. Vytvořte novou rezervaci.",
  stripe_cutoff: "Do uzávěrky už nezbývá dost času na platbu kartou. Zvolte platbu při vyzvednutí.",
  stripe_amount: "Tuto částku nelze zaplatit kartou. Zvolte platbu při vyzvednutí.",
  loyalty_reward: "Odměnu teď nelze použít. Zkontrolujte věrnostní kartu nebo pokračujte bez odměny.",
  loyalty_accounts: "Pro věrnostní karty nejdřív zapněte zákaznické účty.",
} as const;
export type ErrorCode = keyof typeof errors;

export class DomainError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code);
    this.name = "DomainError";
  }
}

export function localDate(now = new Date()) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(TIME_ZONE).toPlainDate().toString();
}

export function addDays(date: string, count: number) {
  return Temporal.PlainDate.from(date).add({ days: count }).toString();
}

export function dateInDb(date: string) {
  return new Date(date + "T00:00:00.000Z");
}

export function fromDbDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function localTime(date: string, time: string, disambiguation: "earlier" | "reject") {
  return new Date(Temporal.PlainDateTime.from(date + "T" + time)
    .toZonedDateTime(TIME_ZONE, { disambiguation }).epochMilliseconds);
}

export function cutoffFor(date: string, schedule: Schedule) {
  return localTime(addDays(date, -1), schedule.cutoffTime, "earlier");
}

export function windowId(window: PickupWindow) {
  return window.start + "–" + window.end;
}

export function readPickupWeek(openingDays: number[], pickup: unknown): PickupWeek {
  const weekly = weeklyPickupSchema.safeParse(pickup);
  if (weekly.success) return weekly.data;
  const windows = windowsSchema.parse(pickup);
  return weeklyPickupSchema.parse([...new Set(openingDays)].sort((a, b) => a - b).map(day => ({ day, windows })));
}

export function windowsOn(date: string, schedule: Schedule) {
  const weekday = Temporal.PlainDate.from(date).dayOfWeek;
  return schedule.week.find(day => day.day === weekday)?.windows ?? [];
}

export function pickupWindows(date: string, schedule: Schedule) {
  return windowsOn(date, schedule).flatMap(window => {
    try {
      localTime(date, window.start, "reject");
      return [{ ...window, id: windowId(window), endsAt: localTime(date, window.end, "reject") }];
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return [];
    }
  });
}

export function assertBookable(date: string, schedule: Schedule, now: Date) {
  if (!dateSchema.safeParse(date).success) throw new DomainError("date");
  const today = localDate(now);
  if (date < today || date > addDays(today, schedule.horizonDays) || !windowsOn(date, schedule).length) throw new DomainError("date");
  if (now >= cutoffFor(date, schedule)) throw new DomainError("cutoff");
  if (pickupWindows(date, schedule).length === 0) throw new DomainError("window");
}

export function selectableDates(schedule: Schedule, now = new Date()) {
  const today = localDate(now);
  return Array.from({ length: schedule.horizonDays + 1 }, (_, index) => addDays(today, index)).filter(date => {
    try {
      assertBookable(date, schedule, now);
      return true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      return false;
    }
  });
}

export const orderSchema = z.strictObject({
  date: dateSchema,
  window: z.string().min(1).max(20),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().max(254).refine(value => !value || z.email().safeParse(value).success),
  phone: z.string().trim().max(32).refine(value => !value || /^[+\d][\d ()-]{5,31}$/.test(value)),
  items: z.array(z.strictObject({ productId: z.string().min(1).max(40), quantity: z.number().int().min(1).max(500) }))
    .min(1).max(40).refine(items => new Set(items.map(item => item.productId)).size === items.length),
  key: z.uuid(),
});

export function remaining(capacity: number, reserved: number) {
  return Math.max(0, capacity - reserved);
}

export const statusLabels = {
  PENDING_PAYMENT: "Čeká na platbu",
  CONFIRMED: "Potvrzeno", READY: "Připraveno", COLLECTED: "Vyzvednuto", CANCELLED: "Zrušeno", NO_SHOW: "Nevyzvednuto",
} as const;
export const sourceLabels = { ONLINE: "Online", PHONE: "Telefon", RECURRING: "Opakovaná" } as const;
export type Status = keyof typeof statusLabels;
export type Transition = Exclude<Status, "CONFIRMED" | "PENDING_PAYMENT">;

export function assertTransition(current: Status, target: Transition, endsAt: Date, now: Date) {
  if (current === target) return;
  if (current === "PENDING_PAYMENT" && target === "CANCELLED") return;
  if (current === "CONFIRMED" || current === "READY") {
    if (target === "CANCELLED" || (target === "NO_SHOW" && now >= endsAt)) return;
    if (current === "CONFIRMED" && target === "READY") return;
    if (current === "READY" && target === "COLLECTED") return;
  }
  throw new DomainError("status");
}
