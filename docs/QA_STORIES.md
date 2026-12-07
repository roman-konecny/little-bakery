# Interview QA walkthrough

The interview story is that online bookings, phone orders, and walk-in plans all draw from one production plan. Start with a customer booking, follow it into the bakery, then show what happens when two people need the same loaf.

## Before the interview

- Run the app with synthetic data. Open the storefront in one browser profile and the admin in another. See the [local login and seed data](DEMO.md) and [infrastructure guide](INFRA.md).
- Pick a day the storefront currently accepts. Keep **Sklad** and **Rezervace** on that same date.
- For the optional stories, check **Nastavení → Volitelné funkce**. Turn on **Zákaznické účty**, **Věrnostní karty**, and **Testovací platby kartou** as needed. The simulated checkout works without Stripe credentials.

## Start here

### 1. Reserve bread as a guest

As a customer, I want to reserve one loaf and choose a pickup window so I know it will be available when I arrive.

1. Add one loaf and choose a bookable date and pickup window. Use a synthetic name and an example.test email. Select payment at pickup and submit.
2. Keep the private confirmation page open. Check the same product and window in **Sklad**, then find the order in **Rezervace**.
3. Mark it **Připraveno**, open **Vydat**, and choose **Zaplaceno a vydáno**. Refresh the customer’s page.

The production plan counts one more loaf in the chosen pickup window. The order appears in the online pickup queue. The final customer status is **Vyzvednuto**, and the paid pickup total increases by the order amount.

### 2. Protect the last loaf across booking channels

As a baker, I want phone orders and web orders to use the same stock so I can keep every promise.

1. In **Sklad → Kapacita výroby na tento den**, choose a product and leave exactly one unit free after existing commitments. The seeded spelt scenario usually starts with one unit free on its busy day.
2. Prepare a checkout for that unit in one browser. Before submitting it, reserve the unit by phone from **Rezervace** on the same date.
3. Try the earlier checkout and refresh the storefront.

The phone booking gets the loaf, the stale web checkout cannot reserve it, and the plan shows one new commitment. Ask what happens if both requests arrive together. The integration suite runs that race and checks that only one wins.

### 3. Turn bookings into a bake plan

As a baker, I want to know what must be ready for pickup and how much I can bake for walk-ins.

1. Pick a bookable date with room for one more loaf. In **Sklad → Naplánovat pečivo na pult**, increase that product’s counter plan by one.
2. Compare the total to bake, remaining capacity, and public availability. Open the print preview to show the pickup windows.
3. Pick a completed seeded day with only settled reservations and open **Uzavřít den**. Try a mismatched baked, sold, and leftover count, then make the counts reconcile with collected reservations.

Counter production rises by one and both free capacity and public availability fall by one. Closing rejects inconsistent counts and keeps the entered figures so the baker can correct them. The saved figures distinguish actual counter sales from the earlier estimate.

## Pick one optional story

### 4. Earn and redeem a bread reward

As a returning customer, I want to see my progress and claim my free loaf.

1. Sign in through **Můj účet** and place a synthetic order for ten loaves in **Chléb**. Leave the account tab open.
2. Mark the reservation ready, then paid and collected in admin. Refresh the account and look for **10 / 10** on **Věrnostní karta**.
3. Add a qualifying loaf to a new reservation. Select it under **Věrnostní odměna** and submit. Cancel that new booking before cutoff to show the reward returning.

Stamps appear after payment and collection. The free loaf consumes stock, its line total is zero, and cancelling restores the ten stamps. The database test checks that two concurrent carts cannot spend the same reward.

### 5. Exercise a payment failure and refund

As a customer, I want a clear outcome when a payment fails or when I cancel a prepaid order.

1. Add a loaf worth at least 15 Kč. Choose **Kartou nanečisto (demo)** at checkout on a date with more than 35 minutes until cutoff.
2. Choose **Simulovat zamítnutí**. Check availability and the bake plan, then choose **Simulovat úspěšnou platbu**.
3. On the returned reservation page, cancel before cutoff.

While pending, the hold uses capacity and the loaf stays out of confirmed production. An approved payment moves it into the plan. Cancelling restores stock and shows a simulated refund. After starting a new cart, reopening the earlier receipt leaves the new cart intact. The separate Stripe webhook test confirms the equivalent signed-event flow.

### 6. Keep existing pickup promises when a feature is turned off

As a bakery manager, I want to turn off recurring reservations without losing orders customers already expect.

1. With **Týdenní rezervace** enabled, open an eligible reservation, choose **Založit týdenní odběr**, and use **Doplnit termíny**. Select a template with a matching weekday inside the booking horizon.
2. Note one generated date and turn the feature off under **Nastavení**.
3. Open **Rezervace** on the generated date and prepare the existing order.

Recurring management is unavailable, and the already booked pickup still appears and can be fulfilled normally.

## Questions to invite

- Where is availability enforced? Show the database transaction and the last-unit test.
- What proves a payment succeeded? Show the signed webhook test and explain that the return page reads the saved status.
- How would support trace a failed booking? Show its support code and find the request in logs using `request_id`.

## Repeat the checks

The [browser suite](../tests/e2e/bakery.spec.ts) covers these workflows using a disposable seeded database. It checks the storefront and admin at mobile widths and verifies the plan’s print layout. The [infrastructure guide](INFRA.md) describes the environment and release checks.
