import { AdminNotice, type AdminQuery } from "@/components/admin";
import { WeeklyPickupHours } from "@/components/pickup-window-picker";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { getSettings } from "@/lib/bakery";
import { capabilities, getCapabilities, isReleased } from "@/lib/capabilities";
import { MAX_PICKUP_WINDOWS, WEEKDAYS } from "@/lib/domain";
import { checkoutProvider } from "@/lib/stripe-config";
import { updateCapability, updateSettings } from "../../actions";

export const metadata = { title: "Nastavení" };

const featureText = {
  recurring: { label: "Týdenní rezervace", help: "Obsluha může zákazníkům domluvit pravidelný odběr a doplňovat termíny." },
  recommendations: { label: "Doporučení pro pult", help: "Ve Skladu uvidíte návrh podle dřívějšího prodeje ve stejný den v týdnu." },
  accounts: { label: "Zákaznické účty", help: "Zákazníci se mohou přihlásit a zobrazit své rezervace. Rezervace bez účtu zůstávají dostupné." },
  loyalty: { label: "Věrnostní karty", help: "Za 10 zaplacených a vyzvednutých chlebů získá přihlášený zákazník jeden chléb zdarma." },
  stripe: { label: "Testovací platby kartou", help: "Zákazníci mohou v rezervaci zvolit testovací platbu přes Stripe." },
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const [query, settings, enabled] = await Promise.all([searchParams, getSettings(), getCapabilities()]);
  const released = capabilities.filter(isReleased);
  const paymentProvider = checkoutProvider();
  return <>
    <div className="admin-heading"><div><h1>Nastavení pekárny</h1><p>Termíny vyzvednutí a kontaktní údaje.</p></div></div>
    <AdminNotice query={query} />
    <form className="form-panel field-grid" action={updateSettings}>
      <WeeklyPickupHours key={JSON.stringify(settings.week)}
        initial={settings.week} weekdays={WEEKDAYS} maximum={MAX_PICKUP_WINDOWS} />
      <div className="form-columns">
        <label>Uzávěrka den před vyzvednutím<input type="time" name="cutoffTime" defaultValue={settings.cutoffTime} required /></label>
        <label>Nejvýše dní dopředu<input type="number" name="horizonDays" min="1" max="60" defaultValue={settings.horizonDays} required /></label>
      </div>
      <fieldset className="field-grid"><legend>Kontakt a adresa</legend><div className="form-columns">
        <label>E-mail<input name="email" type="email" defaultValue={settings.email ?? ""} maxLength={254} /></label>
        <label>Telefon<input name="phone" type="tel" defaultValue={settings.phone ?? ""} maxLength={32} /></label>
        <label>Ulice a číslo<input name="street" defaultValue={settings.street ?? ""} maxLength={120} /></label>
        <label>Město<input name="city" defaultValue={settings.city ?? ""} maxLength={100} /></label>
        <label>PSČ<input name="postalCode" defaultValue={settings.postalCode ?? ""} maxLength={15} /></label>
      </div></fieldset>
      <Button type="submit">Uložit nastavení</Button>
    </form>
    {released.length > 0 && <section className="capability-settings" aria-label="Volitelné funkce">
      <h2>Volitelné funkce</h2>
      {released.map(capability => <form action={updateCapability} className="capability-row" key={capability}
        aria-label={featureText[capability].label}>
        <input type="hidden" name="capability" value={capability} />
        <div><label className="check"><input type="checkbox" name="enabled" defaultChecked={enabled[capability]} /> {featureText[capability].label}</label>
          <p>{capability === "stripe" && paymentProvider === "DEMO" ? "Demo simuluje platby i vrácení peněz." : featureText[capability].help}</p>
          {capability === "loyalty" && !enabled.accounts && <p>Nejdřív zapněte zákaznické účty.</p>}
          {capability === "stripe" && !paymentProvider && <p>Chybí testovací klíč Stripe nebo podpisový klíč webhooku.</p>}</div>
        <Button className="ops-button quiet" type="submit">Uložit</Button>
      </form>)}
    </section>}
  </>;
}
