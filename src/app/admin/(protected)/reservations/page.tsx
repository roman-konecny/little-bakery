import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Clock3, Search, ShoppingBag, X } from "lucide-react";
import { z } from "zod";
import { AdminDayPicker, adminDate, adminLink, type AdminQuery } from "@/components/admin";
import { PhoneBooking, PickupDetails, PickupNext, WindowReady } from "@/components/pickup-controls";
import { requireAdminPage } from "@/lib/auth";
import { catalog, getSettings } from "@/lib/bakery";
import { getCapabilities } from "@/lib/capabilities";
import { db } from "@/lib/db";
import { cutoffFor, dateInDb, pickupWindows, selectableDates, sourceLabels, statusLabels, type Status } from "@/lib/domain";
import { money, reservationCount } from "@/lib/format";
import { orderTotal } from "@/lib/order-totals";

export const metadata = { title: "Rezervace" };

const path = "/admin/reservations";
const filters = [
  ["", "Všechny"], ["CONFIRMED", "K přípravě"], ["READY", "K výdeji"],
  ["COLLECTED", "Vydané"], ["NO_SHOW", "Nevyzvednuté"], ["CANCELLED", "Zrušené"],
] as const;
const orderPriority: Record<Status, number> = { READY: 0, CONFIRMED: 1, COLLECTED: 2, NO_SHOW: 3, CANCELLED: 4, PENDING_PAYMENT: 5 };

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const query = await searchParams;
  const date = await adminDate(query);
  const status = filters.find(([value]) => value === query.status)?.[0] ?? "";
  const search = z.string().max(100).catch("").parse(query.q).trim();
  const [settings, products, reservations, enabled] = await Promise.all([
    getSettings(), catalog(date),
    db.reservation.findMany({
      where: {
        pickupDate: dateInDb(date), status: { not: "PENDING_PAYMENT" },
        NOT: { status: "CANCELLED", checkoutPayment: { is: { status: "PENDING" } } },
      },
      select: {
        id: true, name: true, reference: true, source: true, email: true, phone: true, status: true, paymentStatus: true,
        windowStart: true, windowEnd: true, cutoffAt: true, pickupEndsAt: true, recurringOrigin: { select: { id: true } },
        checkoutPayment: { select: { status: true, provider: true } },
        items: { select: { productId: true, productName: true, unitPrice: true, quantity: true, freeQuantity: true }, orderBy: { productName: "asc" } },
      },
      orderBy: [{ windowStart: "asc" }, { windowEnd: "asc" }, { createdAt: "asc" }],
    }), getCapabilities(),
  ]);

  const now = new Date();
  const cutoff = cutoffFor(date, settings);
  const windows = selectableDates(settings, now).includes(date) ? pickupWindows(date, settings) : [];
  const available = products.filter(product => product.available > 0);
  const counts = Object.fromEntries(filters.filter(([value]) => value).map(([value]) =>
    [value, reservations.filter(order => order.status === value).length]));
  const keyword = fold(search);
  const matchingPhone = /^[+\d ()-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const orders = reservations.map(order => ({
    ...order,
    window: order.windowStart + "–" + order.windowEnd,
    total: orderTotal(order.items),
    late: now >= order.cutoffAt || now >= cutoff,
    ended: now >= order.pickupEndsAt,
  }));
  const filtered = orders.filter(order => (!status || order.status === status) &&
    (!keyword || [order.name, order.reference, order.email, order.phone].some(value => value && fold(value).includes(keyword)) ||
      (matchingPhone && order.phone?.replace(/\D/g, "").includes(matchingPhone))));
  const groups = Map.groupBy(filtered, order => order.window);
  const due = orders.filter(order => order.status === "READY" && order.paymentStatus === "UNPAID")
    .reduce((sum, order) => sum + order.total, 0);
  const collected = orders.filter(order => order.status === "COLLECTED");
  const received = collected.filter(order => order.paymentStatus === "PAID").reduce((sum, order) => sum + order.total, 0);
  const unpaid = collected.filter(order => order.paymentStatus === "UNPAID").reduce((sum, order) => sum + order.total, 0);

  return <div className="ops-page">
    <header className="ops-page-heading">
      <div><h1>Rezervace</h1><p>Výdej pečiva a telefonické objednávky</p></div>
      {windows.length && available.length ? <PhoneBooking key={date} date={date} bookingKey={randomUUID()} windows={windows} products={available} /> :
        <span className="ops-closed"><Clock3 size={15} aria-hidden /> {windows.length ? "Kapacita je naplněná" : "Rezervace na tento den jsou uzavřené"}</span>}
    </header>

    <div className="ops-toolbar">
      <AdminDayPicker date={date} path={path} status={status} search={search} />
      {enabled.recurring && <Link className="ops-button quiet" href="/admin/reservations/recurring">Opakované rezervace</Link>}
      <form className="ops-search" action={path} method="get" role="search" aria-label="Hledat rezervace">
        <input type="hidden" name="date" value={date} />
        {status && <input type="hidden" name="status" value={status} />}
        <Search size={17} aria-hidden />
        <input key={search} type="search" name="q" defaultValue={search} maxLength={100}
          aria-label="Jméno, kód nebo kontakt" placeholder="Jméno, kód nebo kontakt" />
        {search && <Link className="ops-icon-button" href={adminLink(path, date, status)} aria-label="Vymazat hledání"><X size={15} /></Link>}
        <button type="submit" className="ops-search-submit">Hledat</button>
      </form>
    </div>

    <nav className="ops-tabs" aria-label="Stav rezervace">
      {filters.map(([value, label]) => <Link key={value} href={adminLink(path, date, value, search)}
        aria-current={status === value ? "page" : undefined}>
        {label}<span>{value ? counts[value] : reservations.length}</span>
      </Link>)}
    </nav>

    <div className="pickup-layout">
      <div className="pickup-main">
        {groups.size ? Array.from(groups, ([window, entries]) => {
          const { windowStart, windowEnd } = entries[0];
          const groupId = "okno-" + windowStart.replace(":", "") + "-" + windowEnd.replace(":", "");
          const confirmed = orders.filter(order => order.window === window && order.status === "CONFIRMED").length;
          return <section className="pickup-group" key={window} id={groupId} aria-labelledby={groupId + "-title"}>
            <header className="pickup-group-header">
              <div><div className="pickup-time"><Clock3 size={17} aria-hidden /><h2 id={groupId + "-title"}>{window}</h2></div>
                <span>{reservationCount(entries.length)}</span></div>
              {confirmed > 1 && !search && (!status || status === "CONFIRMED") &&
                <WindowReady date={date} start={windowStart} end={windowEnd} count={confirmed} />}
            </header>
            <div className="pickup-column-labels" aria-hidden="true"><span>Zákazník</span><span>Objednávka</span><span>Stav</span><span /></div>
            {entries.sort((a, b) => orderPriority[a.status] - orderPriority[b.status]).map(order => {
              const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
              const first = order.items[0];
              return <article className="pickup-row" key={order.id} data-status={order.status} aria-label={order.name}>
                <div className="pickup-customer">
                  <h3>{order.name}</h3>
                  <span><span className="order-reference">{order.reference}</span><span aria-hidden>·</span><span>{sourceLabels[order.source]}</span></span>
                </div>
                <div className="pickup-items">
                  <strong>{units} ks <span aria-hidden>·</span> {money(order.total)}</strong>
                  {first && <span>{first.quantity}× {first.productName}{order.items.length > 1 && " +" + (order.items.length - 1)}</span>}
                </div>
                <div className="pickup-state">
                  <span className="pickup-status" data-status={order.status}>{statusLabels[order.status]}</span>
                  {order.status !== "CANCELLED" && order.status !== "NO_SHOW" &&
                    <span className="pickup-payment">{order.paymentStatus === "PAID"
                      ? (order.checkoutPayment?.provider === "DEMO" ? "Zaplaceno nanečisto" : order.checkoutPayment ? "Zaplaceno kartou (test)" : "Zaplaceno")
                      : order.total ? "Nezaplaceno" : "Bez platby"}</span>}
                  {order.checkoutPayment?.status === "REFUND_PENDING" && <span className="pickup-payment">Vrácení platby se zpracovává</span>}
                  {order.checkoutPayment?.status === "REFUNDED" && <span className="pickup-payment">
                    {order.checkoutPayment.provider === "DEMO" ? "Vrácení platby simulováno" : "Platba vrácena"}
                  </span>}
                </div>
                <div className="pickup-actions">
                  <PickupNext key={order.status + order.paymentStatus} order={order} />
                  <PickupDetails order={order} allowRecurring={enabled.recurring && !order.recurringOrigin && order.source !== "RECURRING" &&
                    ["CONFIRMED", "READY", "COLLECTED"].includes(order.status)} />
                </div>
              </article>;
            })}
          </section>;
        }) : <section className="ops-empty">
          <span><ShoppingBag size={25} aria-hidden /></span>
          <h2>{status || search ? "Žádné odpovídající rezervace" : "Na tento den tu zatím nic není"}</h2>
          {status || search ? <Link className="ops-button quiet" href={adminLink(path, date)}>Zobrazit všechny rezervace</Link> :
            <p>Rezervace se zobrazí podle času vyzvednutí.</p>}
        </section>}
      </div>

      <aside className="pickup-sidebar" aria-label="Přehled výdeje">
        <div className="pickup-due" role="group" aria-label="Zaplaceno za vydané">
          <p>Zaplaceno za vydané</p><strong>{money(received)}</strong>
          <span>Rezervace s vyzvednutím ve vybraný den</span>
        </div>
        <p className="pickup-order-value"><span>K úhradě při výdeji</span><strong>{money(due)}</strong></p>
        {unpaid > 0 && <p className="pickup-order-value"><span>Vydáno bez úhrady</span><strong>{money(unpaid)}</strong></p>}
        {groups.size > 1 && <nav aria-label="Časy vyzvednutí" className="pickup-jumps">
          <h2>Časy vyzvednutí</h2>
          {Array.from(groups, ([window, entries]) => <a key={window} href={"#okno-" + window.replaceAll(":", "").replace("–", "-")}>
            <span>{window}</span><small>{entries.length}</small><ArrowDownRight size={15} aria-hidden />
          </a>)}
        </nav>}
        <Link className="pickup-plan-link" href={adminLink("/admin", date)}>Sklad pro tento den <ArrowUpRight size={16} aria-hidden /></Link>
      </aside>
    </div>
  </div>;
}
