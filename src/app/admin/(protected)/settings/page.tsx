import { AdminNotice, type AdminQuery } from "@/components/admin";
import { WeeklyPickupHours } from "@/components/pickup-window-picker";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/auth";
import { getSettings } from "@/lib/bakery";
import { MAX_PICKUP_WINDOWS, WEEKDAYS } from "@/lib/domain";
import { updateSettings } from "../../actions";

export const metadata = { title: "Nastavení" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  await requireAdminPage();
  const [query, settings] = await Promise.all([searchParams, getSettings()]);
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
  </>;
}
