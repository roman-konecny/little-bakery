"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, CircleCheck, Ellipsis, Minus, Phone, Plus, Wallet, X } from "lucide-react";
import { bulkReady, phoneOrder, updateStatus, type PickupResult } from "@/app/admin/actions";
import { money, reservationCount } from "@/lib/format";
import { sourceLabels, type Status } from "@/lib/domain";
import { itemTotal } from "@/lib/order-totals";
import { Button } from "./ui/button";

type Order = {
  id: string; name: string; reference: string; source: keyof typeof sourceLabels; email: string | null; phone: string | null;
  status: Status; paymentStatus: "PAID" | "UNPAID"; window: string; total: number; late: boolean; ended: boolean;
  items: { productId: string; productName: string; unitPrice: number; quantity: number; freeQuantity: number }[];
};

function Feedback({ state }: { state: PickupResult }) {
  if (!state.message) return null;
  return state.ok ? <span className="sr-only" role="status">{state.message}</span>
    : <p className="ops-form-error" role="alert">{state.message}</p>;
}

function Dialog({ trigger, triggerClass, triggerLabel, title, className = "", done, children }: {
  trigger: ReactNode; triggerClass: string; triggerLabel?: string; title: string; className?: string; done?: PickupResult;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (done?.ok) dialog.current?.close();
  }, [done]);
  return <div className="ops-dialog-control">
    <Button className={triggerClass} aria-label={triggerLabel} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{trigger}</Button>
    <dialog ref={dialog} className={"ops-dialog " + className} aria-labelledby={titleId}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="ops-dialog-inner">
        <header className="ops-dialog-header"><h2 id={titleId}>{title}</h2>
          <form method="dialog"><Button className="ops-icon-button" type="submit" aria-label="Zavřít"><X size={19} /></Button></form>
        </header>
        {children}
      </div>
    </dialog>
  </div>;
}

function ActionFields({ id, target }: { id: string; target: string }) {
  return <><input type="hidden" name="id" value={id} /><input type="hidden" name="target" value={target} /></>;
}

export function PickupNext({ order }: { order: Order }) {
  const [state, action, pending] = useActionState(updateStatus, {});
  const received = order.paymentStatus === "PAID";
  if (order.status === "CONFIRMED") return <form className="ops-order-next" action={action}>
    <ActionFields id={order.id} target="READY" />
    <Button className="ops-button quiet" type="submit" disabled={pending}><Check size={16} aria-hidden />{pending ? "Ukládáme…" : "Připraveno"}</Button>
    <Feedback state={state} />
  </form>;
  const collect = order.status === "READY";
  if (!collect && (order.status !== "COLLECTED" || received || !order.total)) return null;

  return <Dialog trigger={collect ? <>Vydat <ArrowRight size={16} aria-hidden /></> : <><Wallet size={16} aria-hidden /> Zapsat platbu</>}
    triggerClass={collect ? "ops-button primary" : "ops-button quiet"} title={collect ? "Vydat rezervaci" : "Zapsat platbu"} done={state}>
    <form className="ops-dialog-form" action={action}>
      <ActionFields id={order.id} target={collect ? "COLLECTED" : "PAID"} />
      <div className="ops-dialog-order"><strong>{order.name}</strong><span>{order.reference} · {order.window}</span></div>
      <div className="ops-amount"><span>{order.total === 0 ? "Bez platby" : received ? "Již zaplaceno" : "Částka k úhradě"}</span><strong>{money(order.total)}</strong></div>
      <Feedback state={state} />
      <div className="ops-dialog-actions">
        {collect && !received && order.total > 0 ? <>
          <Button className="ops-button quiet" type="submit" name="markPaid" value="off" disabled={pending}>Vydat bez platby</Button>
          <Button className="ops-button primary" type="submit" name="markPaid" value="on" disabled={pending}><CircleCheck size={17} aria-hidden /> Zaplaceno a vydáno</Button>
        </> : <Button className="ops-button primary" type="submit" disabled={pending}>
          {collect ? "Potvrdit vyzvednutí" : "Potvrdit přijetí platby"}
        </Button>}
      </div>
    </form>
  </Dialog>;
}

export function PickupDetails({ order, allowRecurring }: { order: Order; allowRecurring: boolean }) {
  const [state, action, pending] = useActionState(updateStatus, {});
  const active = order.status === "CONFIRMED" || order.status === "READY";
  return <Dialog trigger={<Ellipsis size={20} aria-hidden />} triggerClass="ops-icon-button ops-more"
    triggerLabel={"Detail rezervace – " + order.name} title={order.name} done={state}>
    <div className="ops-dialog-form">
      <div className="ops-dialog-order"><strong>{order.window}</strong><span>{order.reference} · {sourceLabels[order.source]}</span></div>
      {(order.email || order.phone) && <div className="ops-contacts">
        {order.phone && <a href={"tel:" + order.phone}>{order.phone}</a>}
        {order.email && <a href={"mailto:" + order.email}>{order.email}</a>}
      </div>}
      <ul className="ops-detail-items">{order.items.map(item => <li key={item.productId}>
        <span><b>{item.quantity}×</b> {item.productName}{item.freeQuantity > 0 && " · 1 ks zdarma"}</span><span>{money(itemTotal(item))}</span>
      </li>)}</ul>
      <div className="ops-detail-total"><span>{order.paymentStatus === "PAID" ? "Zaplaceno" : "Celkem"}</span><strong>{money(order.total)}</strong></div>
      {allowRecurring && <Link className="ops-button quiet" href={"/admin/reservations/recurring?origin=" + order.id}>Založit týdenní odběr</Link>}
      {active && <details className="ops-exceptions">
        <summary>Další akce <ChevronRight size={16} aria-hidden /></summary>
        <p>{order.late ? "Po uzávěrce zrušená rezervace zůstane v plánu výroby." : "Zrušením se množství uvolní pro další rezervace."}</p>
        <form action={action} className="ops-dialog-actions">
          <input type="hidden" name="id" value={order.id} />
          {order.late && <input type="hidden" name="allowLate" value="on" />}
          {order.ended && <Button className="ops-button quiet" name="target" value="NO_SHOW" type="submit" disabled={pending}>Označit jako nevyzvednuté</Button>}
          <Button className="ops-button danger" name="target" value="CANCELLED" type="submit" disabled={pending}>
            {order.late ? "Zrušit a ponechat ve výrobě" : "Potvrdit zrušení"}
          </Button>
        </form>
        <Feedback state={state} />
      </details>}
    </div>
  </Dialog>;
}

export function WindowReady({ date, start, end, count }: { date: string; start: string; end: string; count: number }) {
  const [state, action, pending] = useActionState(bulkReady, {});
  return <Dialog trigger={<><Check size={16} aria-hidden /> Okno připraveno <span>{count}</span></>}
    triggerClass="ops-button quiet" title="Označit okno jako připravené" done={state}>
    <form className="ops-dialog-form" action={action}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="start" value={start} /><input type="hidden" name="end" value={end} />
      <p>Označíte {reservationCount(count)} pro vyzvednutí v čase {start}–{end} jako připravené.</p>
      <Feedback state={state} />
      <div className="ops-dialog-actions"><Button className="ops-button primary" type="submit" disabled={pending}>Označit jako připravené</Button></div>
    </form>
  </Dialog>;
}

type BookableProduct = { id: string; name: string; available: number; price: number };

export function PhoneBooking({ date, bookingKey, windows, products }: {
  date: string; bookingKey: string; windows: { id: string }[]; products: BookableProduct[];
}) {
  const [draft, setDraft] = useState({ name: "", phone: "", email: "", window: windows[0]?.id ?? "" });
  const [quantity, setQuantity] = useState<Record<string, number>>({});
  const [state, action, pending] = useActionState(async (previous: PickupResult, formData: FormData) => {
    const result = await phoneOrder(previous, formData);
    if (result.ok) {
      setDraft({ name: "", phone: "", email: "", window: "" });
      setQuantity({});
    }
    return result;
  }, {});
  const total = products.reduce((sum, product) => sum + product.price * (quantity[product.id] ?? 0), 0);
  const units = products.reduce((sum, product) => sum + (quantity[product.id] ?? 0), 0);

  function setUnits(product: BookableProduct, value: number) {
    setQuantity(current => ({ ...current, [product.id]: Math.max(0, Math.min(500, product.available, value || 0)) }));
  }

  return <>
    <Dialog trigger={<><Phone size={17} aria-hidden /> Nová telefonická rezervace</>} triggerClass="ops-button primary"
      title="Telefonická rezervace" className="ops-drawer" done={state}>
      <form className="ops-dialog-form phone-form" action={action}>
        <input type="hidden" name="date" value={date} /><input type="hidden" name="key" value={bookingKey} />
        <fieldset className="field-grid" disabled={pending}>
          <div className="form-columns">
            <label>Jméno zákazníka<input name="name" value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} required minLength={2} maxLength={100} /></label>
            <label>Čas vyzvednutí<select name="window" value={draft.window || windows[0]?.id || ""} onChange={event => setDraft({ ...draft, window: event.target.value })} required>
              {windows.map(window => <option key={window.id} value={window.id}>{window.id}</option>)}
            </select></label>
          </div>
          <details className="ops-phone-contact">
            <summary><ChevronRight size={16} aria-hidden /> Přidat kontakt <span>(nepovinné)</span></summary>
            <div className="form-columns">
              <label>Telefon<input name="phone" type="tel" value={draft.phone} onChange={event => setDraft({ ...draft, phone: event.target.value })} maxLength={32} /></label>
              <label>E-mail<input name="email" type="email" value={draft.email} onChange={event => setDraft({ ...draft, email: event.target.value })}
                onInvalid={event => { const details = event.currentTarget.closest("details"); if (details) details.open = true; }} maxLength={254} /></label>
            </div>
          </details>
        </fieldset>
        <fieldset className="ops-phone-products" disabled={pending}><legend>Pečivo</legend>
          {products.map(product => <div className="ops-phone-product" key={product.id}>
            <div><strong>{product.name}</strong><span>{money(product.price)} · volných {product.available} ks</span></div>
            <div className="ops-stepper">
              <Button className="ops-icon-button" aria-label={"Odebrat kus – " + product.name} disabled={!quantity[product.id]}
                onClick={() => setUnits(product, (quantity[product.id] ?? 0) - 1)}><Minus size={16} /></Button>
              <input aria-label={product.name + " · max. " + product.available} type="number" inputMode="numeric"
                name={"qty:" + product.id} min="0" max={Math.min(500, product.available)} value={quantity[product.id] || ""}
                placeholder="0" onChange={event => setUnits(product, Number(event.target.value))} />
              <Button className="ops-icon-button" aria-label={"Přidat kus – " + product.name}
                disabled={(quantity[product.id] ?? 0) >= Math.min(500, product.available)}
                onClick={() => setUnits(product, (quantity[product.id] ?? 0) + 1)}><Plus size={16} /></Button>
            </div>
          </div>)}
        </fieldset>
        {!state.ok && <Feedback state={state} />}
        <footer className="ops-phone-footer">
          <div><span>{units} ks · celkem</span><strong>{money(total)}</strong></div>
          <Button type="submit" className="ops-button primary" disabled={pending || !units}>
            {pending ? "Ukládáme…" : "Přidat rezervaci"} <ArrowRight size={16} aria-hidden />
          </Button>
        </footer>
      </form>
    </Dialog>
    {state.ok && <p className="ops-success-note" role="status">{state.message}</p>}
  </>;
}
