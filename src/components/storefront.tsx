"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CalendarDays, ChevronDown, Minus, Plus, ShoppingBag, Trash2, Wheat } from "lucide-react";
import { Button } from "./ui/button";
import { formatDate, money } from "@/lib/format";
import { earnsBreadStamp } from "@/lib/loyalty-rules";

type Product = {
  id: string; slug: string; name: string; description: string; category: string;
  price: number; photo: string | null; photoAlt: string | null; available: number;
};
type Cart = Record<string, number>;
const storageKey = "little-bakery-cart-v1";
const cartEvent = "bakery:cart";
let fallbackCart = "";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(cartEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(cartEvent, callback);
  };
}

function snapshot() {
  try {
    return sessionStorage.getItem(storageKey) ?? "";
  } catch {
    return fallbackCart;
  }
}

function saveCart(cart: Cart) {
  fallbackCart = JSON.stringify(cart);
  try { sessionStorage.setItem(storageKey, fallbackCart); } catch { /* Use the in-memory cart. */ }
  window.dispatchEvent(new Event(cartEvent));
}

function useCart(products: Product[]) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "");
  let saved: Cart;
  try { saved = JSON.parse(raw || "{}") ?? {}; } catch { saved = {}; }
  const lines = products.flatMap(product => {
    const quantity = saved[product.id];
    if (!Number.isInteger(quantity) || quantity <= 0 || !product.available) return [];
    return [{ ...product, quantity: Math.min(quantity, product.available, 500) }];
  });
  const quantities = Object.fromEntries(lines.map(line => [line.id, line.quantity]));
  const adjusted = Object.keys(saved).some(id => saved[id] !== quantities[id]);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const total = lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
  function setQuantity(id: string, value: number) {
    if (value > 0) saveCart({ ...quantities, [id]: value });
    else saveCart(Object.fromEntries(lines.filter(line => line.id !== id).map(line => [line.id, line.quantity])));
  }
  return { lines, count, total, quantities, adjusted, setQuantity };
}

export function HeaderCart() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "");
  let count = 0;
  try { count = Object.values(JSON.parse(raw || "{}") as Cart).reduce((sum, value) => sum + value, 0); } catch {}
  return <Link href="/checkout" className="nav-cart" aria-label="Přejít k rezervaci"><ShoppingBag size={18} aria-hidden /> <span>Košík</span><strong>{count}</strong></Link>;
}

export function DatePicker({ date, dates, path = "/" }: { date: string; dates: string[]; path?: string }) {
  return <form className="date-picker" action={path} method="get">
    <CalendarDays size={21} aria-hidden />
    <label htmlFor="pickup-date">Den vyzvednutí</label>
    {dates.length ? <span className="date-select">
      <select id="pickup-date" name="date" defaultValue={date} onChange={event => event.currentTarget.form?.requestSubmit()}>
        {!dates.includes(date) && <option value={date} disabled>{formatDate(date)} (uzavřeno)</option>}
        {dates.map(candidate => <option value={candidate} key={candidate}>{formatDate(candidate)}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden />
    </span> : <strong>Termíny bude možné vybrat později</strong>}
    <noscript><button className="button secondary" type="submit">Změnit</button></noscript>
  </form>;
}

export function ProductPhoto({ product, priority = false, detail = false }: {
  product: Pick<Product, "photo" | "photoAlt" | "name">; priority?: boolean; detail?: boolean;
}) {
  const sizes = detail
    ? "(max-width: 500px) calc(100vw - 28px), (max-width: 620px) calc(100vw - 36px), (max-width: 780px) calc((100vw - 53px) / 2), (max-width: 1320px) calc((100vw - 106px) / 2), 607px"
    : "(max-width: 500px) calc((100vw - 38px) / 2), (max-width: 780px) calc((100vw - 54px) / 2), (max-width: 1090px) calc((100vw - 379px) / 2), (max-width: 1320px) calc((100vw - 438px) / 3), 294px";
  return <div className="product-photo">
    {product.photo ? <Image fill src={product.photo} alt={product.photoAlt || product.name}
      sizes={sizes} loading={priority ? "eager" : undefined} /> :
      <Wheat size={46} strokeWidth={1} aria-hidden />}
  </div>;
}

function Quantity({ product, quantity, onChange }: { product: Product; quantity: number; onChange: (value: number) => void }) {
  if (!quantity) return <Button className="add-button" disabled={!product.available}
    onClick={() => onChange(1)} aria-label={"Přidat " + product.name}><Plus size={17} aria-hidden /></Button>;
  return <div className="quantity-control">
    <button type="button" onClick={() => onChange(quantity - 1)} aria-label={"Odebrat kus – " + product.name}><Minus size={16} aria-hidden /></button>
    <output aria-label={"Počet kusů – " + product.name}>{quantity}</output>
    <button type="button" disabled={quantity >= Math.min(product.available, 500)} onClick={() => onChange(quantity + 1)}
      aria-label={"Přidat " + product.name}><Plus size={16} aria-hidden /></button>
  </div>;
}

function CartSummary({ cart, checkout = false, discount = 0, rewardControl, children }: {
  cart: ReturnType<typeof useCart>; checkout?: boolean; discount?: number; rewardControl?: ReactNode; children?: ReactNode;
}) {
  return <aside className="cart-panel">
    <div className="cart-heading"><ShoppingBag size={22} strokeWidth={1.6} aria-hidden /><h2>{checkout ? "Souhrn rezervace" : "Váš košík"}</h2><span>{cart.count} ks</span></div>
    {!cart.count ? <div className="cart-empty">
      <span className="cart-empty-icon"><ShoppingBag size={27} strokeWidth={1.35} aria-hidden /></span>
      <strong>Košík je zatím prázdný</strong>
      <p>Vyberte si pečivo, které vám připravíme k vyzvednutí.</p>
    </div> : <ul className="cart-lines">
      {cart.lines.map(line => <li key={line.id}>
        <div><strong>{line.name}</strong><small>{line.quantity} ks · {money(line.price)}</small></div>
        <span>{money(line.quantity * line.price)}</span>
        {!checkout && <button className="icon-button" type="button" aria-label={"Odebrat " + line.name}
          onClick={() => cart.setQuantity(line.id, 0)}><Trash2 size={16} aria-hidden /></button>}
      </li>)}
    </ul>}
    {cart.adjusted && <p className="notice" role="status">Pro vybraný den jsme upravili množství podle dostupnosti.</p>}
    {rewardControl}
    {discount > 0 && <p className="cart-discount"><span>Chléb zdarma</span><strong>−{money(discount)}</strong></p>}
    <div className="cart-total"><span>Celkem</span><strong>{money(cart.total - discount)}</strong></div>
    {checkout ? children : cart.count ?
      <Link className="button cart-checkout" href="/checkout">Pokračovat k rezervaci <ArrowRight size={17} aria-hidden /></Link> :
      <Button className="cart-checkout" disabled>Pokračovat k rezervaci <ArrowRight size={17} aria-hidden /></Button>}
  </aside>;
}

function Availability({ count }: { count: number }) {
  return <span className={"availability " + (!count ? "sold-out" : count <= 5 ? "low-stock" : "")}>
    <span aria-hidden />{count ? count + " ks k rezervaci" : "Nedostupné"}
  </span>;
}

export function Storefront({ products, date }: { products: Product[]; date: string }) {
  const [category, setCategory] = useState("");
  const cart = useCart(products);
  const categories = [...new Set(products.map(product => product.category))];
  const visible = category ? products.filter(product => product.category === category) : products;
  return <div className="store-layout">
    <section aria-label="Nabídka pečiva">
      <div className="categories">
        <button type="button" aria-pressed={!category} onClick={() => setCategory("")}>Vše</button>
        {categories.map(name => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
      </div>
      {!visible.length && <p className="notice">V nabídce momentálně není žádné pečivo.</p>}
      <div className="products">
        {visible.map((product, index) => <article className="product-card" key={product.id}>
          <Link tabIndex={-1} aria-hidden href={"/pecivo/" + product.slug + "?date=" + date}>
            <ProductPhoto product={product} priority={index < 3} />
          </Link>
          <div className="product-body">
            <Availability count={product.available} />
            <h2><Link href={"/pecivo/" + product.slug + "?date=" + date}>{product.name}</Link></h2>
            <p>{product.description}</p>
            <div className="product-bottom"><strong>{money(product.price)}</strong>
              <Quantity product={product} quantity={cart.quantities[product.id] ?? 0}
                onChange={value => cart.setQuantity(product.id, value)} />
            </div>
          </div>
        </article>)}
      </div>
    </section>
    <CartSummary cart={cart} />
    {cart.count > 0 && <Link className="button mobile-checkout" href="/checkout">
      <ShoppingBag size={17} aria-hidden /> Košík · {cart.count} ks · {money(cart.total)} <ArrowRight size={17} aria-hidden />
    </Link>}
  </div>;
}

export function ProductDetail({ product, products, date, dates }: {
  product: Product; products: Product[]; date: string; dates: string[];
}) {
  const cart = useCart(products);
  return <div className="detail-grid">
    <ProductPhoto product={product} priority detail />
    <div className="detail-copy">
      <p className="detail-category">{product.category}</p>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
      <DatePicker date={date} dates={dates} path={"/pecivo/" + product.slug} />
      <Availability count={product.available} />
      <div className="product-bottom"><strong>{money(product.price)}</strong>
        <Quantity product={product} quantity={cart.quantities[product.id] ?? 0} onChange={value => cart.setQuantity(product.id, value)} />
      </div>
      {cart.count > 0 && <Link className="button" href="/checkout">Pokračovat k rezervaci <ArrowRight size={17} aria-hidden /></Link>}
    </div>
  </div>;
}

export function CheckoutForm({ products, date, dates, windows, customer, cardPayment, hasBreadReward }: {
  products: Product[]; date: string; dates: string[]; windows: { id: string }[];
  customer: { name: string; email: string } | null; cardPayment?: { minimum: number; demo: boolean };
  hasBreadReward: boolean;
}) {
  const router = useRouter();
  const cart = useCart(products);
  const [changingDate, startDateChange] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [requestKey, setRequestKey] = useState("");
  const [frozen, setFrozen] = useState(false);
  const [attemptedBody, setAttemptedBody] = useState("");
  const [payByCard, setPayByCard] = useState(false);
  const [rewardChoice, setRewardChoice] = useState("");
  const rewardChoices = hasBreadReward ? cart.lines.filter(earnsBreadStamp) : [];
  const reward = rewardChoices.find(line => line.id === rewardChoice);
  const due = cart.total - (reward?.price ?? 0);
  const offersCard = !!cardPayment && due >= cardPayment.minimum;
  const stripe = offersCard && payByCard;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || changingDate) return;
    const values = new FormData(event.currentTarget);
    const key = requestKey || crypto.randomUUID();
    setRequestKey(key);
    const body = attemptedBody || JSON.stringify({
      key, date, window: values.get("window"), name: values.get("name"), email: values.get("email"), phone: values.get("phone"),
      ...(stripe ? { paymentMethod: "STRIPE" } : {}),
      ...(reward ? { rewardProductId: reward.id } : {}),
      items: cart.lines.map(({ id, quantity }) => ({ productId: id, quantity })),
    });
    setAttemptedBody(body);
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/reservations", { method: "POST", headers: { "content-type": "application/json" }, body });
      const result = await response.json();
      if (response.ok) {
        saveCart({});
        if (result.paymentUrl) window.location.assign(result.paymentUrl);
        else router.replace("/reservation/" + result.token);
        return;
      }
      if (result.paymentToken) {
        saveCart({});
        router.replace("/reservation/" + result.paymentToken + "?payment=unavailable");
        return;
      }
      setError(result.error + (result.requestId ? " Kód podpory: " + result.requestId : ""));
      if (response.status < 500 && !(frozen && response.status === 429)) {
        setAttemptedBody("");
        setRequestKey("");
        setFrozen(false);
        return;
      }
      setFrozen(true);
    } catch {
      setError("Spojení se přerušilo. Zkuste odeslat stejnou rezervaci znovu.");
      setFrozen(true);
    } finally {
      setSubmitting(false);
    }
  }

  return <form className="checkout-flow" onSubmit={submit}>
    <div className="form-panel field-grid">
      <fieldset className="field-grid" disabled={frozen || submitting || changingDate}>
        <legend>Vyzvednutí</legend>
        <div className="form-columns">
          <label>Den vyzvednutí
            <select name="date" value={date} disabled={!dates.length} required onChange={event => {
              const next = event.currentTarget.value;
              if (next !== date) startDateChange(() => router.replace("/checkout?date=" + encodeURIComponent(next), { scroll: false }));
            }}>
              {!dates.includes(date) && <option value={date} disabled>{dates.length ? formatDate(date) + " (uzavřeno)" : "Žádné volné termíny"}</option>}
              {dates.map(candidate => <option value={candidate} key={candidate}>{formatDate(candidate)}</option>)}
            </select>
          </label>
          <label>Čas vyzvednutí<select key={date} name="window" required defaultValue="" disabled={!windows.length}><option value="" disabled>Vyberte čas</option>
            {windows.map(window => <option key={window.id} value={window.id}>{window.id}</option>)}</select></label>
        </div>
      </fieldset>
      <fieldset className="field-grid" disabled={frozen || submitting}>
        <legend>Kontaktní údaje</legend>
        <label>Jméno a příjmení<input name="name" autoComplete="name" minLength={2} maxLength={100} defaultValue={customer?.name} required /></label>
        <label>E-mail<input name="email" type="email" autoComplete="email" maxLength={254} defaultValue={customer?.email} readOnly={!!customer} required /></label>
        <label>Telefon <span className="optional">(nepovinné)</span><input name="phone" type="tel" autoComplete="tel" maxLength={32} /></label>
      </fieldset>
    </div>
    <CartSummary cart={cart} checkout discount={reward?.price} rewardControl={rewardChoices.length > 0 && <label className="cart-reward">
      Věrnostní odměna
      <select value={reward?.id ?? ""} onChange={event => setRewardChoice(event.target.value)} disabled={frozen || submitting || changingDate}>
        <option value="">Bez odměny</option>
        {rewardChoices.map(line => <option value={line.id} key={line.id}>{line.name} zdarma</option>)}
      </select>
    </label>}>
      {offersCard ? <fieldset className="field-grid checkout-payment" disabled={frozen || submitting}>
        <legend>Platba</legend>
        <label className="check"><input type="radio" name="payment" checked={!stripe} onChange={() => setPayByCard(false)} /> Při vyzvednutí</label>
        <label className="check"><input type="radio" name="payment" checked={stripe} onChange={() => setPayByCard(true)} />
          {cardPayment?.demo ? "Kartou nanečisto (demo)" : "Kartou přes Stripe (test)"}</label>
      </fieldset> : <p className="cart-footnote">{reward && due === 0 ? "Bez platby." : "Platba při vyzvednutí."}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <Button type="submit" disabled={submitting || changingDate || (!frozen && (!cart.count || !windows.length))}>
        {submitting ? "Odesíláme…" : frozen ? "Zkusit odeslat znovu" : stripe ? "Přejít k platbě" : "Potvrdit rezervaci"} <ArrowRight size={17} aria-hidden />
      </Button>
    </CartSummary>
  </form>;
}
