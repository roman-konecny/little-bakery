import Link from "next/link";
import { ArrowUpRight, ChevronDown, LockKeyhole } from "lucide-react";
import { AdminDayPicker, adminDate, adminLink, AdminNotice, type AdminQuery } from "@/components/admin";
import { PrintButton } from "@/components/admin-client";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { production } from "@/lib/bakery";
import { formatDate } from "@/lib/format";
import { updateDailyCapacity } from "../actions";

export const metadata = { title: "Sklad" };

export default async function ProductionPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const query = await searchParams;
  const date = await adminDate(query);
  const plan = await production(date);
  const total = plan.deadlines.reduce((sum, deadline) => sum + deadline.total, 0);
  return <div className="ops-page production-page">
    <header className="ops-page-heading"><div><h1>Sklad</h1><p className="print-only">{formatDate(date)} · {date.slice(0, 4)}</p></div><PrintButton /></header>
    <div className="ops-toolbar no-print"><AdminDayPicker date={date} path="/admin" />
      <Link className="ops-button quiet" href={adminLink("/admin/reservations", date)}>Rezervace na tento den <ArrowUpRight size={16} aria-hidden /></Link></div>
    <AdminNotice query={query} />
    <section className="plan-board" aria-labelledby="plan-deadlines-title">
      <header className="plan-board-header">
        <div><h2 id="plan-deadlines-title">Připraveno k výdeji</h2>
          {plan.deadlines.length > 0 && <p>Každý sloupec uvádí kusy pro svůj termín.</p>}
        </div>
        {total > 0 && <p className="plan-day-total"><strong>{total} ks</strong> celkem</p>}
      </header>
      {plan.rows.length ?
        <div className="table-scroll ops-plan-table" tabIndex={0} role="region" aria-label="Počty kusů podle termínu">
          <table className="admin-table schedule-table">
            <thead><tr>
              <th scope="col">Pečivo</th>
              {plan.deadlines.map(deadline => <th scope="col" key={deadline.time}>Do {deadline.time}</th>)}
              <th scope="col">Celkem</th>
            </tr></thead>
            <tbody>
              {plan.rows.map(row => <tr key={row.id}>
                <th scope="row">{row.name}{!row.active && <small>skryto</small>}</th>
                {plan.deadlines.map(deadline => {
                  const amount = deadline.quantities.get(row.id) ?? 0;
                  return <td key={deadline.time}>{amount || <span className="plan-zero" aria-label="0 kusů">—</span>}</td>;
                })}
                <td><strong>{row.total}</strong></td>
              </tr>)}
            </tbody>
            <tfoot><tr><th scope="row">Celkem ks</th>
              {plan.deadlines.map(deadline => <td key={deadline.time}>{deadline.total}</td>)}
              <td>{total}</td>
            </tr></tfoot>
          </table>
        </div>
      : <p className="plan-note">{plan.regularlyOpen ? "Na tento den není co upéct." : "Na tento den není nastaven běžný provoz."}</p>}
    </section>
    {plan.capacity.length > 0 && <details className="capacity-panel no-print" open={query.capacity === "1" ? true : undefined}>
      <summary>Kapacita rezervací na tento den <ChevronDown size={17} aria-hidden /></summary>
      <div className="capacity-body">
        <p>Výchozí limity jsou v sekci Sortiment. Změny zde platí jen pro vybraný den.</p>
        {plan.capacity.map(row => <form action={updateDailyCapacity} className="capacity-row"
          key={[date, row.id, row.override, row.defaultCapacity].join(":")} aria-label={"Kapacita – " + row.name}>
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="productId" value={row.id} />
          <div className="capacity-product">
            <label htmlFor={"capacity-" + row.id}>{row.name}</label>
            <span>Obsazeno {row.reserved} ks · Výchozí limit {row.defaultCapacity} ks</span>
          </div>
          <input type="number" id={"capacity-" + row.id} name="capacity" min={row.reserved} max={5000} required
            aria-label={"Limit rezervací – " + row.name} defaultValue={row.override ?? row.defaultCapacity} />
          <div className="capacity-actions">
            <Button className="ops-button quiet" type="submit">Uložit</Button>
            {row.override !== undefined && <Button className="ops-button quiet" type="submit" name="mode" value="default" formNoValidate>
              Obnovit výchozí
            </Button>}
          </div>
        </form>)}
      </div>
    </details>}
    {plan.locked && plan.rows.length > 0 && <p className="plan-hint no-print"><LockKeyhole size={15} aria-hidden /> Uzávěrka proběhla.</p>}
  </div>;
}
