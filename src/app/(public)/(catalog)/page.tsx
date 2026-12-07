import Link from "next/link";
import { Clock3, MapPin } from "lucide-react";
import { DatePicker, Storefront } from "@/components/storefront";
import { catalog, getSettings } from "@/lib/bakery";
import { brandName } from "@/lib/brand";
import { homepageDemoCredentials } from "@/lib/demo-admin";
import { dateSchema, localDate, selectableDates, WEEKDAYS, windowId } from "@/lib/domain";
import { indexable, publicMetadata, serializeJsonLd, siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = publicMetadata("Pečivo k vyzvednutí", "Prohlédněte si nabídku Malého pekařství a rezervujte si chléb nebo pečivo na vybraný den.", "/");
const schemaDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function Home({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const [settings, query] = await Promise.all([getSettings(), searchParams]);
  const dates = selectableDates(settings);
  const date = dateSchema.safeParse(query.date).data ?? dates[0] ?? localDate();
  const products = await catalog(date);
  const demo = homepageDemoCredentials();
  const { week, cutoffTime, street, city, postalCode, phone, email } = settings;
  const hours = Map.groupBy(week, day => day.windows.map(windowId).join(", "));
  const hasAddress = Boolean(street && city && postalCode);
  const structured = indexable && hasAddress ? {
    "@context": "https://schema.org", "@type": "Bakery", name: brandName, url: siteUrl.href,
    telephone: phone || undefined,
    address: { "@type": "PostalAddress", streetAddress: street, addressLocality: city, postalCode, addressCountry: "CZ" },
    openingHoursSpecification: [...hours.values()].flatMap(days => days[0].windows.map(window => ({
      "@type": "OpeningHoursSpecification", dayOfWeek: days.map(({ day }) => "https://schema.org/" + schemaDays[day - 1]),
      opens: window.start, closes: window.end,
    }))),
  } : null;
  return <main className="shell public-main" id="obsah">
    {structured && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structured) }} />}
    <div className="store-intro">
      <div>
        <h1>Pečivo k vyzvednutí</h1>
        <p>Vyberte si pečivo a my vám ho odložíme na vybraný den.</p>
      </div>
      <DatePicker date={date} dates={dates} />
    </div>
    {demo && <details className="demo-tip">
      <summary>Tip pro demo · Přihlášení do správy</summary>
      <dl>
        <div><dt>E-mail</dt><dd><code>{demo.email}</code></dd></div>
        <div><dt>Heslo</dt><dd><code>{demo.password}</code></dd></div>
      </dl>
      <Link href="/admin/login" className="back-link">Otevřít přihlášení do správy</Link>
    </details>}
    {!dates.includes(date) && dates.length > 0 && <p className="notice" role="status">Na tento den jsou rezervace uzavřené. Vyberte jiný den.</p>}
    <Storefront products={products} date={date} />
    <section className="pickup-info" id="vyzvednuti">
      <h2>Vyzvednutí v pekárně</h2>
      <div>
        <p><Clock3 size={21} aria-hidden /><span>{Array.from(hours, ([times, days]) => <span className="block" key={times}>
          {days.map(({ day }) => WEEKDAYS[day - 1]).join(", ")} · {times}
        </span>)}
          Rezervace přijímáme do {cutoffTime} den předem. Platí se při vyzvednutí.</span></p>
        {(hasAddress || phone || email) && <p><MapPin size={21} aria-hidden /><span>
          {hasAddress && <>{street}, {postalCode} {city}<br /></>}
          {phone && <><a href={"tel:" + phone.replaceAll(" ", "")}>{phone}</a><br /></>}
          {email && <a href={"mailto:" + email}>{email}</a>}
        </span></p>}
      </div>
    </section>
  </main>;
}
