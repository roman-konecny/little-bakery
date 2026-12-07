# Malé pekařství product brief

## Customer problem and objectives

A small Czech bakery takes orders by phone, on paper, and at the counter. Staff have to add up quantities by hand, remember when each order must be ready, and explain shortages to customers. The bakery still needs bread on the shelf for customers who walk in.

- Give the baker a reliable answer for what to bake, how much, and by when.
- Make reserving and collecting familiar bread quick, with the same availability online and over the phone.
- Protect room for the counter and learn from leftovers without asking staff to record each sale.
- Improve repeat ordering where demand justifies it.

## Assumptions and questions we can test

- One location, one daily cap per product, a small assortment, and pay at pickup are enough for the first bakery. A product cap is a planning choice made by the operator. Shared oven capacity may become a constraint after observing real work.
- The operator can make a rough counter allocation before opening and enter three counts per product after service. This is a hypothesis about staff time and data quality.
- Regular pickup windows are useful production deadlines. The baker decides when each batch goes into the oven.
- Same-weekday counter sales are a starting point for ordinary weeks. Holidays, changing opening hours, promotions and unattributed shortages can make comparisons misleading.
- A weekly repeat with the same basket and pickup window covers a meaningful share of repeat buyers. Staff-mediated consent and filling the next dates are a deliberately small test of that demand.

## Decisions

| Decision | Rationale |
| --- | --- |
| Keep guest checkout and phone orders | Customers can reserve without an account, and the baker can take calls without doing a second tally. |
| Give each product one physical cap per day | Staff can commit part of a bake to the counter. All reservations and the counter allocation compete for the same units. A daily override accommodates staffing, special bakes, or equipment changes. |
| Show production commitments and sales values separately | Confirmed, ready, and collected reservations have a value based on their booked prices. No-shows and late cancellations still explain part of the bake. Counter value is the current price times the planned units if they all sell. Cash collected for reservations remains in Rezervace. |
| Take counts at closing | One daily entry captures actual production, counter sales and what remained. It balances against handed-over reservations, including items handed over before payment. Entirely blank product rows create no history. Unsold includes leftovers that are donated or discarded. |
| Offer a simple recommendation when the sample is adequate | For each product, the median of counter sales from the previous 12 matching weekdays with leftovers is easy to explain. At least three such days are required. Days with zero production or full sell-through are shown as excluded because unmet demand is unknown. A baker can enter any amount that fits available capacity. |
| Keep optional releases separate from bakery preferences | Deployment flags release implemented features. Bakery settings opt into them. Staff can still handle previously generated orders even when recurring scheduling is disabled. |

## Success measures

- Compare the time to prepare and check the next bake plan against the paper workflow. Observe where staff still recount or copy quantities.
- Track the share of orders placed online, over the phone or through a recurring plan, and the share that are collected, cancelled or marked as no-shows.
- Measure unsold units as a share of actual output by product, alongside sold-out days. Look for changes in both so a lower leftover count does not hide missed demand.
- Measure closing completion, correction rates, and effort before relying on recommendations. Ask staff why they accepted or changed a suggested quantity.
- Measure reservation sell-through and paid pickup value independently of the estimate for planned counter units.

These are measures to validate with an operator. The demo supplies synthetic examples, with no claimed business outcomes.

## Optional capabilities

1. **Recurring reservations** help regular customers collect their usual order. With agreement, staff start a weekly plan from an existing reservation and fill future dates within the booking horizon. Staff can skip an unbooked week, pause, or end the plan. Already booked dates stay in the normal pickup workflow and can be cancelled individually under the existing rules.
2. **Historical recommendations** give the baker a quantified second opinion before choosing a counter quantity. They require a recorded closing history and never save a plan automatically.
3. **Pickup reminders** could reduce missed collections. Validate no-show frequency, preferred channels, consent, and useful timing before adding delivery. Deferred.
4. **Online prepayment** could reduce unpaid handovers or protect high-risk orders. A Stripe test-mode pilot separates this choice from default pay-at-pickup and exercises holds and refunds without charging real cards. Validate that the problem justifies the extra step and refund handling before considering a live rollout.
5. **Customer accounts** give returning customers a place to find and manage reservations made after signing in. Guest checkout is still available. Existing private links remain the access method for guest bookings.
6. **Bread loyalty cards** reward repeat pickups. Every ten paid and collected loaves in an eligible signed-in order unlock one free loaf. The bakery can enable the feature independently of payments.

## Non-goals

Point of sale, a sales ledger, ingredient inventory, oven scheduling, delivery, fully automated forecasting, a marketplace, and automatic recurring card charges are outside the current product. The staff-managed weekly pilot has no customer self-service or background generation. Customer accounts have no password reset or email verification in this pilot.

## Questions for a bakery owner

- Which next-day decisions take the most time, and what do staff use to make them now?
- How much stock must stay available for walk-ins, and when would staff commit that quantity?
- What ends a typical sales day, and can staff count leftovers and counter sales from an existing tally or till report?
- How often do no-shows, late cancellations, stockouts, and unpaid pickups cause actual loss?
- Where do you want to make exceptions for regular customers, special orders and holidays?
- Which products and weekdays behave differently enough to exclude from comparisons?
- Who would agree to a repeat order, and what notice would staff need to set aside or release a week?
