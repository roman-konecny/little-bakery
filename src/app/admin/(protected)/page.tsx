import Link from "next/link";
import { headers } from "next/headers";
import { ArrowUpRight, ChevronDown, LockKeyhole } from "lucide-react";
import { AdminDayPicker, adminDate, adminLink, AdminNotice, type AdminQuery } from "@/components/admin";
import { ClosingForm, PrintButton } from "@/components/admin-client";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { production } from "@/lib/bakery";
import { formatDate, money } from "@/lib/format";
import { operation, requestId } from "@/lib/observability";
import { historyWeeks, minimumComparableDays } from "@/lib/demand";
import { updateDailyCapacity, updateWalkInPlan } from "../actions";

export const metadata = { title: "Sklad" };

export default async function ProductionPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const query = await searchParams;
  const date = await adminDate(query);
  const plan = await operation(requestId((await headers()).get("x-request-id")), "production.view", () => production(date));
  const total = plan.rows.reduce((sum, row) => sum + row.total, 0);
  const reserved = plan.rows.reduce((sum, row) => sum + row.reserved, 0);
  const walkIn = total - reserved;
  const held = plan.rows.reduce((sum, row) => sum + row.held, 0);
  const free = plan.rows.reduce((sum, row) => sum + row.remaining, 0);
  const hasClosing = plan.rows.some(row => row.actual?.actualProduced != null);
  return <div className="ops-page production-page">
    <header className="ops-page-heading"><div><h1>Sklad</h1><p className="print-only">{formatDate(date)} · {date.slice(0, 4)}</p></div><PrintButton /></header>
    <div className="ops-toolbar no-print"><AdminDayPicker date={date} path="/admin" />
      <Link className="ops-button quiet" href={adminLink("/admin/reservations", date)}>Rezervace na tento den <ArrowUpRight size={16} aria-hidden /></Link></div>
    <AdminNotice query={query} />
    <section className="plan-board" aria-labelledby="plan-deadlines-title">
      <header className="plan-board-header">
        <div><h2 id="plan-deadlines-title">Plán výroby</h2>
          <p>Časy označují, kdy mají být rezervace připravené. Pozdě zrušené a nevyzvednuté kusy zůstávají v plánu.</p>
          {held > 0 && <p>Čeká na platbu {held} ks. Tyto kusy jsou dočasně odečtené z volné kapacity.</p>}
          {plan.deadlines.length > 0 && <p className="plan-scroll-note no-print">Další sloupce zobrazíte posunutím tabulky.</p>}
        </div>
      </header>
      {plan.rows.length ?
        <div className="table-scroll ops-plan-table" tabIndex={0} role="region" aria-label="Počty kusů podle termínu">
          <table className="admin-table schedule-table">
            <thead><tr>
              <th scope="col">Pečivo</th>
              <th scope="col">Upéct celkem</th>
              <th scope="col">Rezervace k výrobě</th>
              <th scope="col">Na pult</th>
              <th scope="col">Volná kapacita</th>
              {plan.deadlines.map(deadline => <th scope="col" key={deadline.time}>Do {deadline.time}</th>)}
            </tr></thead>
            <tbody>
              {plan.rows.map(row => <tr key={row.id}>
                <th scope="row">{row.name}{!row.active && <small>skryto</small>}</th>
                <td><strong>{row.total}</strong></td><td>{row.reserved}</td><td>{row.walkIn}</td><td>{plan.canClose ? "—" : row.remaining}</td>
                {plan.deadlines.map(deadline => {
                  const amount = deadline.quantities.get(row.id) ?? 0;
                  return <td key={deadline.time}>{amount || <span className="plan-zero" aria-label="0 kusů">—</span>}</td>;
                })}
              </tr>)}
            </tbody>
            <tfoot><tr><th scope="row">Celkem ks</th>
              <td>{total}</td><td>{reserved}</td><td>{walkIn}</td><td>{plan.canClose ? "—" : free}</td>
              {plan.deadlines.map(deadline => <td key={deadline.time}>{deadline.total}</td>)}
            </tr></tfoot>
          </table>
        </div>
      : <p className="plan-note">{plan.regularlyOpen ? "Na tento den není co upéct." : "Na tento den není nastaven běžný provoz."}</p>}
    </section>
    {plan.rows.length > 0 && <dl className="plan-value">
      <div><dt>Hodnota potvrzených a vydaných rezervací</dt><dd>{money(plan.reservationValue)}</dd></div>
      <div><dt>Odhad tržby u pultu při vyprodání</dt><dd>{money(plan.walkInValue)}</dd></div>
    </dl>}
    {plan.editableWalkIn && plan.rows.length > 0 && <details className="capacity-panel no-print" open={query.walkIn === "1" || undefined}>
      <summary>Naplánovat pečivo na pult <ChevronDown size={17} aria-hidden /></summary>
      <div className="capacity-body">
        <p>Plán pro pult využívá stejnou kapacitu jako rezervace. Upravujete jen vybraný den.</p>
        {plan.recommendations && <p>Doporučení používá medián prodeje u pultu za stejný den v týdnu za posledních {historyWeeks} týdnů. Potřebuje alespoň {minimumComparableDays} dny se zbylými kusy.</p>}
        {plan.rows.filter(row => row.active || row.walkIn > 0).map(row => {
          const advice = plan.recommendations?.get(row.id);
          return <form action={updateWalkInPlan} className="capacity-row" key={[date, row.id, row.walkIn].join(":")} aria-label={"Plán pro pult – " + row.name}>
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="productId" value={row.id} />
            <div className="capacity-product">
              <label htmlFor={"walk-in-" + row.id}>{row.name}</label>
              <span>Rezervace {row.reserved} ks · Kapacita {row.override ?? row.dailyCapacity} ks</span>
              {row.held > 0 && <span>Čeká na platbu {row.held} ks</span>}
              {plan.recommendations && <span>{advice?.quantity != null
                ? <>Doporučení {advice.quantity} ks · Srovnatelné dny {advice.comparable}</>
                : <>Málo údajů · Srovnatelné dny {advice?.comparable ?? 0}</>}
                {!!advice?.soldOut && <> · Vynechané vyprodané dny {advice.soldOut}</>}
                {!!advice?.noStock && <> · Vynechané dny bez výroby {advice.noStock}</>}
              </span>}
            </div>
            <input type="number" id={"walk-in-" + row.id} name="quantity" min={0} required
              max={row.active ? row.walkIn + row.remaining : row.walkIn}
              aria-label={"Kusy na pult – " + row.name} defaultValue={row.walkIn} />
            <div className="capacity-actions"><Button type="submit" className="ops-button quiet">Uložit</Button></div>
          </form>;
        })}
      </div>
    </details>}
    {plan.capacity.length > 0 && <details className="capacity-panel no-print" open={query.capacity === "1" ? true : undefined}>
      <summary>Kapacita výroby na tento den <ChevronDown size={17} aria-hidden /></summary>
      <div className="capacity-body">
        <p>Výchozí limity jsou v sekci Sortiment. Změny zde platí jen pro vybraný den.</p>
        {plan.capacity.map(row => <form action={updateDailyCapacity} className="capacity-row"
          key={[date, row.id, row.override, row.defaultCapacity].join(":")} aria-label={"Kapacita – " + row.name}>
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="productId" value={row.id} />
          <div className="capacity-product">
            <label htmlFor={"capacity-" + row.id}>{row.name}</label>
            <span>V plánu {row.total} ks · Výchozí limit {row.defaultCapacity} ks{row.held > 0 && <> · Čeká na platbu {row.held} ks</>}</span>
          </div>
          <input type="number" id={"capacity-" + row.id} name="capacity" min={row.total + row.held} max={5000} required
            aria-label={"Limit výroby – " + row.name} defaultValue={row.override ?? row.defaultCapacity} />
          <div className="capacity-actions">
            <Button className="ops-button quiet" type="submit">Uložit</Button>
            {row.override !== undefined && <Button className="ops-button quiet" type="submit" name="mode" value="default" formNoValidate>
              Obnovit výchozí
            </Button>}
          </div>
        </form>)}
      </div>
    </details>}
    {plan.canClose && plan.rows.length > 0 && <details className="capacity-panel no-print" open={query.closing === "1" || undefined}>
      <summary>Uzavřít den {hasClosing && <span className="closing-saved">Záznam uložen</span>}<ChevronDown size={17} aria-hidden /></summary>
      {plan.pending ? <div className="capacity-body">
        <p>Nejdřív dokončete výdej nebo označte nevyzvednuté objednávky.</p>
        <Link className="ops-button quiet" href={adminLink("/admin/reservations", date)}>Přejít na rezervace</Link>
      </div> : <ClosingForm date={date} rows={plan.rows} key={date} />}
    </details>}
    {plan.locked && plan.rows.length > 0 && <p className="plan-hint no-print"><LockKeyhole size={15} aria-hidden /> Uzávěrka rezervací proběhla.</p>}
  </div>;
}
