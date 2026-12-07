import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { AdminNotice, adminLink, type AdminQuery } from "@/components/admin";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { getCapabilities } from "@/lib/capabilities";
import { dateSchema, DomainError, fromDbDate, statusLabels } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { recurringIdSchema, recurringOverview } from "@/lib/recurring";
import { updateRecurring } from "../../../actions";

export const metadata = { title: "Opakované rezervace" };
type Query = AdminQuery & { origin?: string; created?: string; blocked?: string };

export default async function RecurringPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAdminPage();
  if (!(await getCapabilities()).recurring) notFound();
  const query = await searchParams;
  const overview = await recurringOverview(recurringIdSchema.safeParse(query.origin).data ?? "").catch(error => {
    if (error instanceof DomainError && error.code === "missing") notFound();
    throw error;
  });
  const blocked = typeof query.blocked === "string" ? query.blocked.split(",").slice(0, 9)
    .map(date => dateSchema.safeParse(date).data).filter(date => date !== undefined) : [];
  const created = typeof query.created === "string" && /^[0-9]$/.test(query.created) ? query.created : null;
  return <div className="ops-page">
    <Link className="back-link" href="/admin/reservations"><ArrowLeft size={17} aria-hidden /> Zpět na rezervace</Link>
    <header className="ops-page-heading"><div><h1>Opakované rezervace</h1>
      <p>Týdenní odběry domluvené se zákazníky. Termíny doplňuje obsluha.</p></div></header>
    {created !== null && !query.error ? <p className="notice" role="status">Nově rezervované termíny: {created}.
      {blocked.length > 0 && <> Nepodařilo se rezervovat {blocked.map(date => formatDate(date)).join(", ")}. Ověřte kapacitu, sortiment a časy vyzvednutí.</>}
    </p> : <AdminNotice query={query} />}
    {overview.origin && <form action={updateRecurring} className="form-panel field-grid recurring-create">
      <h2>Založit týdenní odběr pro {overview.origin.name}</h2>
      <p>Stejné pečivo, množství, den v týdnu a čas jako {formatDate(fromDbDate(overview.origin.pickupDate))} v čase {overview.origin.windowStart}–{overview.origin.windowEnd}.</p>
      <input type="hidden" name="id" value={overview.origin.id} />
      <label className="check"><input type="checkbox" name="consent" required /> Zákazník souhlasil s týdenním odběrem.</label>
      <Button className="ops-button primary" name="mode" value="create" type="submit">Založit odběr</Button>
    </form>}
    <div className="recurring-list">
      {overview.schedules.map(({ id, originReservation: order, status, occurrences, skipped, availableDates }) => <article className="recurring-order" key={id}>
        <header><h2>{order.name}</h2><span className="status-tag">{status === "ACTIVE" ? "Aktivní" : "Pozastaveno"}</span></header>
        <p>Každý týden jako {formatDate(fromDbDate(order.pickupDate))} · {order.windowStart}–{order.windowEnd}</p>
        <p>{order.items.map(item => item.quantity + "× " + item.productName).join(", ")}</p>
        {occurrences.length > 0 && <ul className="recurring-dates" aria-label="Vytvořené termíny">
          {occurrences.map(order => <li key={fromDbDate(order.pickupDate)}>
            <Link href={adminLink("/admin/reservations", fromDbDate(order.pickupDate))}>{formatDate(fromDbDate(order.pickupDate))}</Link>
            <span>{statusLabels[order.status]}</span>
          </li>)}
        </ul>}
        {skipped.length > 0 && <p>Vynecháno {skipped.map(date => formatDate(date)).join(", ")}</p>}
        <form action={updateRecurring} className="recurring-actions">
          <input type="hidden" name="id" value={id} />
          {status === "ACTIVE" && availableDates.length > 0 && <Button className="ops-button primary" name="mode" value="fill" type="submit">Doplnit termíny</Button>}
          <Button className="ops-button quiet" name="mode" value={status === "ACTIVE" ? "pause" : "resume"} type="submit">
            {status === "ACTIVE" ? "Pozastavit" : "Obnovit"}
          </Button>
        </form>
        {status === "ACTIVE" && availableDates.length > 0 && <form action={updateRecurring} className="recurring-actions">
          <input type="hidden" name="id" value={id} />
          <label>Termín k vynechání <select name="occurrence">{availableDates.map(date => <option key={date} value={date}>{formatDate(date)}</option>)}</select></label>
          <Button className="ops-button quiet" name="mode" value="skip" type="submit">Vynechat termín</Button>
        </form>}
        <details className="ops-exceptions">
          <summary>Ukončit odběr</summary>
          <p>Vytvořené rezervace zůstávají platné. Jednotlivé termíny můžete zrušit v Rezervacích.</p>
          <form action={updateRecurring}>
            <input type="hidden" name="id" value={id} />
            <Button className="ops-button danger" name="mode" value="cancel" type="submit">Potvrdit ukončení</Button>
          </form>
        </details>
      </article>)}
    </div>
    {!overview.origin && !overview.schedules.length && <p className="notice">Týdenní odběr založíte v detailu existující rezervace.</p>}
  </div>;
}
