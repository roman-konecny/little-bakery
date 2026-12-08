# Malé pekařství demo

Open [the local catalog](http://127.0.0.1:3000). Use an isolated demo database and follow the setup in [README.md](../README.md). To reproduce this login, set these values before seeding the disposable demo database.

| Field | Value |
| --- | --- |
| Admin page | `/admin/login` |
| Email | `demo@littlebakery.example` |
| Password | `local-bakery-demo-2026` |

Open **Ukázkové přihlášení** on the sign-in page for published credentials. The tip appears on an unindexed demo configured with the exact admin credentials above.

The seed also creates the shared customer below. Enable **Zákaznické účty** in **Nastavení** to show the credentials on the customer sign-in page and try the account flow. Use synthetic contact details and reservations when signing in with this shared account.

| Field | Value |
| --- | --- |
| Customer page | `/account` |
| Email | `zakaznik@demo.littlebakery.example` |
| Password | `local-customer-demo-2026` |

## Five minutes

Use the [QA stories](QA_STORIES.md) for expected results and interviewer follow-ups. The [infrastructure guide](INFRA.md) covers local setup and a hosted demo.

1. **0:00–0:45** In the storefront, select the first bookable day and reserve one loaf as a guest. Keep the private link and note the pickup time.
2. **0:45–2:00** Open **Sklad** on that date. Find the loaf's pickup deadline and four production columns. Change its quantity under **Naplánovat pečivo na pult** and show how the total to bake, free capacity, and estimated counter value change. Refresh the storefront to see the revised availability.
3. **2:00–3:20** In **Rezervace**, enter a phone order for the same day. Mark the guest order **Připraveno**, then **Zaplaceno a vydáno**. The paid total and the guest's private status update independently of the counter estimate.
4. **3:20–4:30** In **Sklad**, select the last completed seeded pickup day. Open **Uzavřít den** and record 14 sourdough loaves baked, 11 sold at the counter, and 2 unsold. The remaining loaf is the seeded collected reservation. Save and reopen the entry.
5. **4:30–5:00** Show the print preview and explain why a late cancellation stays on the bake sheet. The original issue was the time and uncertainty involved in tallying the next bake.

## Representative seed data

- Household baskets of one or two loaves and a few rolls or pastries, a named office breakfast order, online and phone orders, and two pickup windows.
- Planned counter quantities on the first bookable date for sourdough, rolls, and croissants.
- A different date with 23 of 24 spelt loaves reserved across several households.
- A recent service day with a collected and paid order, a no-show, and a cancellation. A fresh seed makes its closing example immediately usable.
- Four comparable weekday closings for sourdough. Three have leftovers, with 11, 13 and 16 counter sales. One sold out and is excluded, so the example recommendation is 13.

## Optional flows

- **Recurring.** Set `RELEASE_RECURRING=true` on the server and restart. In **Nastavení**, enable **Týdenní rezervace**. Open a confirmed, ready or collected non-recurring order, start a weekly pickup, and confirm the customer's agreement. Use **Doplnit termíny** and follow a generated date back to **Rezervace**. Use **Vynechat termín** before generating that week, or cancel a booked date in **Rezervace**. To see a capacity conflict, set the product's free capacity to zero on the target date before filling. Disable the bakery setting to verify that the management page closes while the generated date stays available for pickup.
- **Historical advice.** Set `RELEASE_DEMAND_RECOMMENDATIONS=true` and restart. Enable **Doporučení pro pult** in **Nastavení**. On the first bookable date, open the counter planner. Compare the seeded sourdough recommendation to a product showing **Málo údajů**. The suggestion leaves the entered plan unchanged until the operator saves a quantity.
- **Accounts.** Release `RELEASE_CUSTOMER_ACCOUNTS` and enable **Zákaznické účty** in **Nastavení**. Open **Můj účet**, create a customer account, and sign in before ordering. The order appears in the account. A guest order with the same email still uses its private link.
- **Demo sign-in.** Set `DEMO_SOCIAL_LOGIN=true` in the isolated demo and restart. In **Můj účet → Přihlášení nanečisto**, choose **Google**, **Seznam.cz**, or **Facebook**. Signing out and choosing the same provider again in the same browser profile returns you to the same synthetic customer account.
- **Loyalty card.** Release `RELEASE_LOYALTY_CARDS` and enable **Věrnostní karty** alongside customer accounts. Place a signed-in reservation for ten loaves in **Chléb**. Mark the reservation paid and collected in admin. The account card now shows 10/10 and the next eligible cart offers one free loaf.
- **Simulated checkout.** Follow the [demo setup](../README.md#simulated-checkout). Add a loaf, choose **Kartou nanečisto (demo)** at checkout, and try a decline followed by a success. Open **Rezervace** to find the confirmed order marked **Zaplaceno nanečisto**. Cancel before cutoff to see a simulated refund. To try Stripe's hosted sandbox separately, use the [Stripe setup](../README.md#stripe-checkout-in-test-mode).
- Pickup reminders are deferred.

## Interview discussion

- Why counter planning uses the same serializable capacity budget as an online or phone order, including races and retries.
- Why reservation-backed value, estimated counter value, and paid handovers are different figures.
- How actual counts reconcile with collected reservations without a point-of-sale workflow, and why sold-out observations cannot tell us how much demand was missed.
- Why the first recurring workflow is staff-managed, how repeated fills stay idempotent, and what disabling the capability does to existing dates.
- How to trace a rejected booking from its support code without logging names, phone numbers, emails, or private links.
