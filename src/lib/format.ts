export const currency = new Intl.NumberFormat("cs-CZ", { style: "currency", currency: "CZK", minimumFractionDigits: 0 });
const plurals = new Intl.PluralRules("cs-CZ");

export function money(amount: number) {
  return currency.format(amount / 100);
}

export function reservationCount(count: number) {
  const form = plurals.select(count);
  return count + (form === "one" || form === "few" ? " rezervace" : " rezervací");
}

export function formatDate(date: string, style: "long" | "short" = "long") {
  return new Intl.DateTimeFormat("cs-CZ", {
    timeZone: "UTC", weekday: style, day: "numeric", month: style === "long" ? "long" : "numeric",
  }).format(new Date(date + "T12:00:00Z"));
}
