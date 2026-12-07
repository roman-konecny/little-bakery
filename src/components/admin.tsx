import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, dateInDb, dateSchema, errors, localDate, selectableDates } from "@/lib/domain";
import { getSettings, inProduction } from "@/lib/bakery";
import { db } from "@/lib/db";
import { AdminDateField } from "./admin-client";

export type AdminQuery = { date?: string; success?: string; error?: string; support?: string; status?: string; q?: string;
  capacity?: string; walkIn?: string; closing?: string };

export function AdminNotice({ query }: { query: AdminQuery }) {
  const code = query.error && Object.hasOwn(errors, query.error) ? query.error as keyof typeof errors : "unavailable";
  if (query.error) return <p role="alert" className="notice error no-print">{errors[code]}
    {query.support && /^[a-z0-9-]{8,64}$/i.test(query.support) && <> Kód podpory: {query.support}</>}</p>;
  if (query.success) return <p role="status" className="notice no-print">Změna byla uložena.</p>;
  return null;
}

export async function adminDate(query: AdminQuery) {
  const explicit = dateSchema.safeParse(query.date).data;
  if (explicit) return explicit;
  const today = localDate();
  const pickupDate = dateInDb(today);
  const [reservation, counterPlan, settings] = await Promise.all([
    db.reservation.findFirst({ where: { pickupDate, ...inProduction }, select: { id: true } }),
    db.dailyProduction.findFirst({ where: { pickupDate, walkIn: { gt: 0 } }, select: { productId: true } }),
    getSettings(),
  ]);
  return reservation || counterPlan ? today : selectableDates(settings)[0] ?? today;
}

export function adminLink(path: string, date: string, status?: string, search?: string) {
  const params = new URLSearchParams({ date });
  if (status) params.set("status", status);
  if (search) params.set("q", search);
  return path + "?" + params;
}

export function AdminDayPicker({ date, path, status, search }: { date: string; path: string; status?: string; search?: string }) {
  const today = localDate();
  return <div className="ops-day-picker">
    <Link className="ops-icon-button" href={adminLink(path, addDays(date, -1), status, search)} aria-label="Předchozí den"><ChevronLeft size={17} /></Link>
    <form action={path} method="get">
      {status && <input type="hidden" name="status" value={status} />}
      {search && <input type="hidden" name="q" value={search} />}
      <AdminDateField key={date} date={date} />
      <noscript><button type="submit" className="button secondary small">Zobrazit</button></noscript>
    </form>
    <Link className="ops-icon-button" href={adminLink(path, addDays(date, 1), status, search)} aria-label="Následující den"><ChevronRight size={17} /></Link>
    {today !== date && <Link className="ops-today" href={adminLink(path, today, status, search)}>Dnes</Link>}
  </div>;
}
