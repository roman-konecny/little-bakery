# Little bakery

Little bakery helps a fictional Czech artisan bakery take reservations online and over the phone. Both channels feed the same daily production plan. Staff can see what to bake, print the plan, and track pickup and payment. Customers choose a pickup window and get a private link to check or cancel their reservation.

## Run locally

Use Node.js 22.12 or newer and PostgreSQL 17. Docker Compose provides a local PostgreSQL instance.

```sh
docker compose up -d --wait
npm ci
```

Copy `.env.example` to `.env` and set `NEXTAUTH_SECRET` to a random secret of at least 32 characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Keep `SITE_URL` and `NEXTAUTH_URL` aligned with the origin you use in your browser.

For an isolated demo database, set `DEMO_SEED=true`, `DEMO_ADMIN_EMAIL` and `DEMO_ADMIN_PASSWORD` (at least 12 characters). The seed creates eight products and relative-date synthetic reservations. Use the same credentials at `/admin/login`.

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

Open [the local catalog](http://localhost:3000). Reseeding adds missing demo rows and preserves existing data. To completely reset a disposable Compose database, remove its volume with `docker compose down -v`, restart PostgreSQL, and reapply the migration and seed.

## Demo walkthrough

1. Open the catalog, select a bookable date, add a product, reserve as a guest, and save the private link.
2. Log in at `/admin`, select that date, and see how many reserved items need to be ready for each pickup window. Open **Kapacita rezervací na tento den** to override a product's default limit before cutoff.
3. Open **Rezervace**, add a telephone order for the same date, and check its effect on the plan.
4. Mark the guest order ready, then collected and paid. Reopen the private link to verify its status.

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
- PostgreSQL and Prisma persist products, settings, reservation snapshots, and pickup status. The production plan groups reserved quantities by pickup window.
- Zod and Temporal validate inputs and calculate Prague pickup dates and cutoff instants. Booking and capacity updates use serializable transactions with bounded retries.
- Auth.js credentials login uses scrypt password hashes and an active-admin check on every restricted page and mutation. PostgreSQL rate-limits login and public booking changes. Set `TRUSTED_CLIENT_IP_HEADER` only if the ingress overwrites that header with the verified client address. Otherwise, each operation uses a shared bucket.

## Deploy

Use a Node.js host with HTTPS and a PostgreSQL database. Configure `DATABASE_URL`, `NEXTAUTH_URL`, `SITE_URL`, and `NEXTAUTH_SECRET` as environment variables. Install with `npm ci`, build with `npm run build`, apply `npm run db:migrate` as a release step, and run `npm run start`. Point the host's readiness probe at `/api/health/ready` and its liveness probe at `/api/health/live`. Keep the DB connection timeout short in `DATABASE_URL`.

Provision the first real administrator with `npm run db:admin` and `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD`. Remove the bootstrap variables once the account exists. Keep demo data in an isolated database, leave `SEO_INDEXABLE=false`, and use the platform's preview protection if available. Avoid logging URL paths on token routes, query strings, and request payloads in the reverse proxy.

The project has no published demo URL.

## Logs, traces and health

- The app returns `X-Request-ID` and emits structured logs. Important operations include a duration, outcome, and bounded error code. Set `APP_RELEASE` to the commit SHA. When a customer reports a booking error, search logs by its support code in `request_id`. Inspect the associated `reservation.rejected` outcome or `checkout.submit` error, then check for transaction conflicts sharing the request or trace ID.
- Next.js instrumentation registers one OpenTelemetry provider. Checkout, availability, and booking transactions create spans and include available trace/span IDs in logs. The default exporter configuration is local logs only. Set `TRACES_SAMPLE_RATE` for sampling. Optional `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` enable scrubbed server and public browser error events. Browser errors use `NEXT_PUBLIC_APP_RELEASE`. Local operation needs no telemetry credentials.
- Group logs by event, `outcome`, and `error_code` for operation volume, rejection rates, transaction conflicts, and duration p50/p95. Use ingress metrics for all HTTP request volume, 5xx and latency. Suggested alerts are sustained 5xx, repeated readiness failures, and unusual latency. Use `NEXT_PUBLIC_WEB_VITALS=true` at build time only when appropriate for the deployment. It samples public LCP, INP and CLS into first-party logs without URLs or visitor IDs.
- Measure bookings using DB counts by source and status, reserved units, and item price snapshots. The plan reports reservation value, with payment tracked separately. Measure staff time saved by observing the previous and new workflows with a bakery operator.

## SEO launch

The demo serves Czech catalog HTML, unique product metadata, canonical URLs, and an active-product sitemap. It defaults to `noindex`. Private pages also send `no-store` and `no-referrer`.

For a real bakery, configure the verified street address, city, postal code, hours and contact first. Set the canonical production origin and explicitly enable `SEO_INDEXABLE=true` before rebuilding. Confirm the HTML, sitemap and robots output, then validate the conditional `Bakery` JSON-LD. The real owner can verify Search Console, submit `/sitemap.xml`, and claim or update the verified Google Business Profile. Add ingredient and allergen content from the operator's verified recipes. [Google local business structured data guidance](https://developers.google.com/search/docs/appearance/structured-data/local-business)

The fictional demo uses generated product images, stored locally as WebP files in `public/products/`. For a live bakery, use photography of its own products. To change a product image, deploy the asset in `public/products/` and set its path and alt text in **Sortiment**.

## Limits

This version covers pay-at-pickup reservations. Recurring orders, customer accounts, email or SMS delivery, online payments, and production snapshots with change deltas are deferred. The private link is the customer receipt. Hosted telemetry export, sourcemap upload, field performance, and production alerts require a live environment.

See [DECISIONS.md](DECISIONS.md) for the production rules and implementation trade-offs.
