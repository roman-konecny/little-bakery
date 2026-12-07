# Malé pekařství

Malé pekařství helps a fictional Czech artisan bakery take reservations online and over the phone. Both channels feed a daily production plan that also budgets bread for walk-in customers. Staff can see what to bake, print the plan, track pickup and payment, and record actual counts once at closing. Customers choose a pickup window and get a private link to check or cancel their reservation.

## Run locally

Use Node.js 22.12 or newer and PostgreSQL 17. Docker Compose provides a local PostgreSQL instance.

```sh
docker compose up -d --wait
npm ci
```

Copy `.env.example` to `.env` and set `NEXTAUTH_SECRET` to a random secret of at least 32 characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Keep `SITE_URL` and `NEXTAUTH_URL` aligned with the origin you use in your browser.

For an isolated demo database, set `DEMO_SEED=true`, `DEMO_ADMIN_EMAIL` and `DEMO_ADMIN_PASSWORD` (at least 12 characters). The seed creates eight products, relative-date synthetic reservations, and sample counter plans and closings. Use the same credentials at `/admin/login`.

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

Open [the local catalog](http://localhost:3000). Reseeding adds missing demo rows and preserves existing data. To completely reset a disposable Compose database, remove its volume with `docker compose down -v`, restart PostgreSQL, and reapply the migration and seed.

## Demo walkthrough

See [DEMO.md](docs/DEMO.md) for the five-minute walkthrough, [QA_STORIES.md](docs/QA_STORIES.md) for interviewer scenarios, and [PRODUCT.md](docs/PRODUCT.md) for the product reasoning and validation questions.

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Set `RUN_DB_TESTS=true` to include integration tests against an isolated, migrated PostgreSQL database. Playwright uses the built app and a seeded database with demo login credentials. It writes synthetic reservations, so use a separate test database. Set `PLAYWRIGHT_BASE_URL` if you run the app on another local origin. CI provisions a fresh database and runs the same checks.

## Architecture

- Next.js App Router with server-rendered catalog and admin pages, TypeScript, Tailwind, and a local shadcn-style button.
- PostgreSQL and Prisma persist products, settings, reservation snapshots, pickup status, daily counter allocations, and closing counts. The production plan groups reserved quantities by pickup window and shows how much capacity the counter and reservations have committed.
- Zod and Temporal validate inputs and calculate Prague pickup dates and cutoff instants. Booking and capacity updates use serializable transactions with bounded retries.
- Auth.js credentials login uses scrypt password hashes and an active-admin check on every restricted page and mutation. PostgreSQL rate-limits login and public booking changes. Set `TRUSTED_CLIENT_IP_HEADER` only if the ingress overwrites that header with the verified client address. Otherwise, each operation uses a shared bucket.

## Deploy

See [INFRA.md](docs/INFRA.md) for a clean local setup, Render deployment steps, and the Stripe sandbox configuration.

Use a Node.js host with HTTPS and a PostgreSQL database. Configure `DATABASE_URL`, `NEXTAUTH_URL`, `SITE_URL`, and `NEXTAUTH_SECRET` as environment variables. Install with `npm ci`, build with `npm run build`, apply `npm run db:migrate` as a release step, and run `npm run start`. Point the host's readiness probe at `/api/health/ready` and its liveness probe at `/api/health/live`. Keep the DB connection timeout short in `DATABASE_URL`.

Provision the first real administrator with `npm run db:admin` and `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD`. Remove the bootstrap variables once the account exists. Keep demo data in an isolated database, leave `SEO_INDEXABLE=false`, and use the platform's preview protection if available. Avoid logging URL paths on token routes, query strings, and request payloads in the reverse proxy.

The project has no published demo URL.

## Optional capabilities

The server release flags `RELEASE_RECURRING` and `RELEASE_DEMAND_RECOMMENDATIONS` default to `false`. For local development, set them in `.env` and restart the server. In a deployment, use the host's runtime environment. Each released feature shows a checkbox in **Nastavení**. Change that checkbox and click its **Uložit** button. Both the release flag and the saved bakery setting must be on for the capability to work.

**Naplánovat pečivo na pult** and **Uzavřít den** are part of the core **Sklad** workflow. The recommendations flag controls historical advice inside the counter planner. Existing recurring bookings retain their dates, price snapshots, capacity and pickup or cancellation workflow. Recurring schedules generate only when staff explicitly fill the booking horizon.

`RELEASE_CUSTOMER_ACCOUNTS` releases **Zákaznické účty**. Customers can use their email and password to sign in, see their own reservations, and cancel where the regular rules permit. The email is an unverified login identifier. Guest reservations made before signup stay accessible through their private links. Disabling accounts suspends customer access and retains reservations. Guest checkout remains available.

`DEMO_SOCIAL_LOGIN=true` adds **Přihlášení nanečisto** to the account page when customer accounts are enabled and the site runs with `DEMO_SEED=true` and `SEO_INDEXABLE=false`. Google, Seznam.cz, and Facebook each open a separate synthetic account for the current browser profile. These choices run entirely inside the demo and use a signed browser cookie that expires after 30 days.

`RELEASE_LOYALTY_CARDS` releases **Věrnostní karty** when customer accounts are enabled. Online reservations made while signed in earn one stamp per paid and collected loaf in the **Chléb** category, starting when the feature is enabled. After ten stamps, the customer can choose one loaf already in the cart for free. Each reservation can use one reward. The free loaf uses normal stock and earns no stamp. A cancelled order or expired payment hold returns its reward. A no-show retains the redemption because the bakery held the loaf. Disabling the feature preserves balances and existing reservations.

### Simulated checkout

For an isolated demo, set `STRIPE_DEMO_MODE=true`, `DEMO_SEED=true`, `SEO_INDEXABLE=false`, and `RELEASE_STRIPE_PAYMENTS=true`, then restart the app and enable **Testovací platby kartou** in **Nastavení**. **Kartou nanečisto (demo)** opens an in-app payment screen with success and decline buttons. It uses the same stock hold and confirmation rules as Stripe. Refunds are simulated locally. The demo needs no card details, keys, or network connection to Stripe.

The mode is stored on each payment so a simulated payment can never be settled or refunded through Stripe. Set `STRIPE_DEMO_MODE=false` to use the Stripe sandbox instead.

### Stripe Checkout in test mode

1. Set `STRIPE_DEMO_MODE=false`. Provide `STRIPE_SECRET_KEY` from a Stripe sandbox and the `STRIPE_WEBHOOK_SECRET` for that sandbox's webhook. Use `RELEASE_STRIPE_PAYMENTS=true` and restart the app. In **Nastavení**, enable **Testovací platby kartou**. The app accepts test keys only. Live keys and live webhook events are rejected. [Stripe testing](https://docs.stripe.com/testing)
2. Subscribe to `checkout.session.completed` and `checkout.session.expired` at `/api/stripe/webhook`. To test localhost, run `stripe listen --events checkout.session.completed,checkout.session.expired --forward-to http://127.0.0.1:3000/api/stripe/webhook` and use the listener's signing secret. Keep `SITE_URL` and `NEXTAUTH_URL` aligned with the storefront origin. [Stripe webhooks](https://docs.stripe.com/webhooks)
3. Use a cart of at least 15 Kč and a pickup day with more than 35 minutes left before cutoff. The checkout has a 35-minute hold. Pending quantities reduce availability across booking channels but enter the bake plan only after a signed, matching payment event. Events arriving after the hold or cutoff trigger a refund. Keep the keys and webhook running after disabling new card payments so open sessions and refunds can finish. [Stripe Checkout session expiration](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe currency minimums](https://docs.stripe.com/currencies)
4. Run `npm run payments:refunds` periodically to retry or check pending refunds, and investigate persistent failures using the Stripe sandbox dashboard and `payment.refund` logs. The command can run as a small scheduled job on the app host. Online card details stay on Stripe's hosted page.

## Logs, traces and health

- The app returns `X-Request-ID` and emits structured logs. Important operations include a duration, outcome, and bounded error code. Set `APP_RELEASE` to the commit SHA. When a customer reports a booking error, search logs by its support code in `request_id`. Inspect the associated `reservation.rejected` outcome or `checkout.submit` error, then check for transaction conflicts sharing the request or trace ID.
- Next.js instrumentation registers one OpenTelemetry provider. Checkout, availability, and booking transactions create spans and include available trace/span IDs in logs. The default exporter configuration is local logs only. Set `TRACES_SAMPLE_RATE` for sampling. Optional `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` enable scrubbed server and public browser error events. Browser errors use `NEXT_PUBLIC_APP_RELEASE`. Local operation needs no telemetry credentials.
- Group logs by event, `outcome`, and `error_code` for operation volume, rejection rates, transaction conflicts, and duration p50/p95. Use ingress metrics for all HTTP request volume, 5xx and latency. Suggested alerts are sustained 5xx, repeated readiness failures, and unusual latency. Use `NEXT_PUBLIC_WEB_VITALS=true` at build time only when appropriate for the deployment. It samples public LCP, INP and CLS into first-party logs without URLs or visitor IDs.
- Track `reservation.created`, `reservation.cancelled`, `reservation.collected` and `reservation.no_show` by source. Monitor `recurring.created`, `recurring.status_changed`, `recurring.skipped`, `recurring.filled` and `recurring.conflict` for schedule activity. `production.closed` counts products saved at closing. `production.recommendations` reports the number of products with adequate history. Repeated page views repeat the recommendation event, so use closing records for unique historical days.
- Measure bookings using DB counts by source and status, reserved units, and item price snapshots. The plan reports reservation value, with payment tracked separately. Measure staff time saved by observing the previous and new workflows with a bakery operator.

## SEO launch

The demo serves Czech catalog HTML, unique product metadata, canonical URLs, and an active-product sitemap. It defaults to `noindex`. Private pages also send `no-store` and `no-referrer`.

For a real bakery, configure the verified street address, city, postal code, hours and contact first. Set the canonical production origin and explicitly enable `SEO_INDEXABLE=true` before rebuilding. Confirm the HTML, sitemap and robots output, then validate the conditional `Bakery` JSON-LD. The real owner can verify Search Console, submit `/sitemap.xml`, and claim or update the verified Google Business Profile. Add ingredient and allergen content from the operator's verified recipes. [Google local business structured data guidance](https://developers.google.com/search/docs/appearance/structured-data/local-business)

The fictional demo uses generated product images, stored locally as WebP files in `public/products/`. For a live bakery, use photography of its own products. To change a product image, deploy the asset in `public/products/` and set its path and alt text in **Sortiment**.

## Limits

Pay at pickup is the default. Card payments are test-mode only. Self-service password recovery, email verification, email and SMS delivery, and production snapshots with change deltas are deferred. The guest receipt is a private link. Recurring dates are staff-managed and any agreement or notice takes place outside the app. Hosted telemetry export, sourcemap upload, field performance, and production alerts require a live environment.

See [DECISIONS.md](docs/DECISIONS.md) for the production rules and implementation trade-offs.
