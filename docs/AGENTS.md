# Malé pekařství — product and engineering brief

## Mission
Build a deployed, reliable MVP for a fictional small Czech artisan bakery. Customers currently reserve bread by phone; managing reservations and calculating production takes too much time. Make the production plan the primary admin experience. Secondary goal: turn occasional customers into regular customers. This is a hiring assignment: prioritize judgment, usability and correctness over feature count.

## Agent instructions
- Inspect the repository first; preserve working conventions. If empty, follow the stack below.
- Implement the P0 vertical slice before P1. Do not silently expand scope. Record material assumptions and trade-offs in `DECISIONS.md`.
- Keep UI Czech, source code and technical documentation English. Use **Malé pekařství** as the brand. Use CZK and the Europe/Prague time zone.
- Run lint, typecheck, tests and build before declaring completion. Do not claim deployment, delivery of notifications or telemetry export unless verified.
- Keep business rules in testable domain functions, not React components. Prefer straightforward code over generic frameworks and speculative abstractions.

## Scope
**P0 (required):** public catalog, guest reservations, admin login, telephone reservations, availability/cutoff enforcement, daily production plan, pickup workflow, printable plan, seed data, deployment instructions, baseline SEO and observability.

**P1 (only after P0 works):** recurring reservations, email confirmation/reminders, production plan locking and deltas, Stripe test-mode payments, optional customer accounts. Prioritize recurring reservations over payments or loyalty points. If omitted, document the limitation and remove inactive UI affordances.

**Non-goals:** multi-tenancy, loyalty points, AI forecasting, oven scheduling, ingredient inventory, accounting, delivery, POS integrations, custom analytics infrastructure, microservices, Redis, Kubernetes.

## UX and routes
Public: `/` catalog and bakery information; `/pecivo/[slug]` useful, indexable product detail; `/checkout`; `/reservation/[token]` private reservation details; optional `/account` for P1.
Admin: `/admin/login`, `/admin` (production plan), `/admin/reservations`, `/admin/products`, `/admin/settings`.

Public UI: warm cream background, restrained brown accent, readable typography, genuine or licensed product imagery, mobile-first. Products immediately visible; no oversized hero. Show pickup date, product availability, quantities and cart total. Checkout requires no registration. Show pickup window, name, email and optional phone, payment at pickup by default. After confirmation offer recurring pickup only if implemented. Use an unguessable management token, not a sequential reference, for guest access.

Admin UI: neutral, compact, tablet-friendly, four navigation items. Production plan is home. Date picker and a printable table with products, reservation quantities by pickup deadline, and total to bake. Reservations: date/status filter, search, source, pickup window, payment status, collected payment total, quick phone entry, ready/collected/cancel actions. Bulk ready action. Phone entry must not require email. Products: name, description, photo, category, price, reservation capacity, active flag. Settings: opening days, pickup windows, cutoff, reservation horizon, contact and address. Use clear empty/loading/error states, keyboard navigation and accessible contrast. No charts unless they solve a real problem.

## Business rules
- Single location. Date-specific inventory; pickup date is a local calendar date, timestamps stored as UTC. Default cutoff 17:00 the day before pickup; configurable. Validate DST, opening days, pickup windows and horizon server-side.
- Production is derived from reserved quantities. Include confirmed, ready, collected and no-show reservations for the production date, plus late cancellations retained in production. Exclude early cancellations and pending payment. Collected items continue to count against capacity. Preserve locked quantities if P1 locking exists.
- `available = max(0, effectiveCapacity - reservedQuantity - unexpiredPaymentHolds)` before cutoff. Effective capacity comes from the pickup date's product override in Sklad or the default in Sortiment. Public availability is zero after cutoff or on closed dates. Validate capacity changes against existing reservations and holds.
- Use DB transactions and deterministic row locking or serializable isolation with bounded retry. Revalidate every product within the transaction. Multi-item reservations are atomic. Price and product name snapshots come from DB, never client. Use integer minor currency units. Prevent duplicate form submissions with idempotency keys.
- States: CONFIRMED -> READY -> COLLECTED; CANCELLED and NO_SHOW are explicit terminal states. No-show only after pickup ends. Cancellation before cutoff releases capacity; after cutoff require explicit admin action and preserve production already committed (if locking omitted, disallow quantity changes after cutoff). Do not permit a late cancellation to silently reduce already prepared production. Admin phone orders obey same capacity and cutoff; P1 overrides must be explicit, bounded by capacity and show plan delta.
- Payment status separate from reservation status. P0 pay at pickup, track unpaid/paid. P1 online payments: signed idempotent webhooks, expiring holds, safe late-payment handling/refund; never trust client redirect. Test mode only.
- P1 recurring: weekly weekdays, products, quantity, window, pause/skip/cancel. Generate concrete reservations within rolling horizon, unique schedule/date constraint, surface capacity conflicts. Pay at pickup; no automatic card billing. Use a simple scheduled job only if needed.
- P1 plan locking: snapshot planned quantities, show subsequent authorized changes as explicit deltas, never rewrite snapshot silently.
- Notifications: confirmation, pickup reminder, ready. No individual baking-stage notifications. Use a provider or clearly labeled local notification log; failures must not undo reservations.

## Architecture
Next.js App Router, TypeScript, PostgreSQL, Prisma, Auth.js, Tailwind and shadcn/ui, Zod, Vitest and Playwright. Use compatible stable versions and lockfile. Modular monolith, Node runtime for DB and instrumentation. Prefer server-rendered public content and server components; client components for interactions. Suggested modules: catalog, reservations, production, auth, notifications, observability. No generic repository/service factories unless justified.

Entities: Product, Reservation, ReservationItem (name/price snapshot), BakerySettings, AdminUser; optional Customer, RecurringOrder, PaymentHold/PaymentEvent and locked plan snapshot. Store contact information only when necessary. Index pickup date/status and relevant foreign keys. Add constraints for positive quantities and nonnegative prices/capacities. Soft-disable products referenced by reservations.

## Observability — P0 acceptance requirement
Keep setup lightweight: structured server logs + correlated traces + error reporting. Prefer Sentry for error reporting and performance (one hosted backend), and Next.js instrumentation/OpenTelemetry for traces where compatible. Do not initialize competing tracing providers; choose one SDK owner, document it. Optional OTLP export if an existing collector is available; no custom observability cluster. Local operation must work without credentials.

### Logs
Use a small server-only logger (e.g. Pino), JSON to stdout in deployed environments, readable local output. Fields: timestamp, level, event, service, environment, release (commit SHA), request_id, trace_id/span_id when available, duration_ms, outcome, error_code. Use stable event names. Establish request context with AsyncLocalStorage or SDK facilities; generate/validate bounded request IDs and return a correlation header for support. Record release/environment at startup. Log each important operation once at its boundary; expected domain rejections are not exceptions.

Events: reservation.created, reservation.rejected (reason: cutoff/capacity/validation), reservation.cancelled, reservation.status_changed, auth.failed (no credentials), notification.failed, payment.webhook_processed (P1), recurring.conflict (P1). Log unexpected errors with sanitized stack and correlation context. Never log names, emails, phones, cookies, secrets, payment details, management tokens, raw request bodies or URLs containing tokens. Redact before export, including SDK auto-captured data, breadcrumbs and trace attributes. Avoid logging reservation IDs unless genuinely needed; never use IDs as metric labels. No session replay by default.

### Traces and error reporting
Use framework instrumentation entrypoint; instrument checkout mutation, availability calculation, DB transactions for booking, and optional external calls. Capture server and browser errors with environment/release tags; upload source maps securely and avoid publishing credentials. Configure sampling via env (e.g. 10% production traces, full local/demo traces when safe). Expected validation/capacity conflicts should not pollute error reporting. Document how to find a failed request from its support ID. No telemetry outage may block business mutations.

### Metrics and health
Capture request count, error rate and duration (p50/p95), reservation success/rejections by bounded reason, transaction conflicts, notification failures and optional webhook/job failures. Use SDK/backend metrics if supported; otherwise document structured-log queries for derived metrics and their limitations. Track public Core Web Vitals (LCP, INP, CLS) without personal data, subject to privacy/consent requirements. Provide `/api/health/live` and `/api/health/ready` (bounded DB check, 503 if unavailable, no internals). Document useful alerts: sustained 5xx, readiness failures, abnormal latency, notification/job failures when enabled. No invented measurements or alerts claimed configured.

### Product measurement
Measure reservation completion, confirmed quantity, online vs phone vs recurring share, cancellation/no-show rate and reservation value. Keep funnel events minimal and privacy-aware; avoid third-party marketing trackers by default. Admin business totals come from DB, not best-effort telemetry. Never call reservation value realized revenue. Measure time saved with actual operator feedback, not fictional claims.

## SEO and discovery — P0 acceptance requirement
Goal: discoverable local bakery and products, not a generic marketing site. Public information must be useful to humans and crawlable without JS. Actual ranking is not guaranteed.
- Server-render unique product detail pages with stable slugs, descriptive Czech titles/meta descriptions, canonical URLs, H1, product name, real description, price in CZK, image alt, ingredients/allergens if verified, pickup context and internal links. No invented ingredients, dietary claims or reviews. Home page includes bakery name, real location, opening hours, contact and pickup details when configured. Do not create doorway pages or keyword-stuffed text.
- Use Next.js metadata APIs, metadataBase, Open Graph, social images, favicon, semantic HTML and `lang=cs`. Generate sitemap for active canonical public pages only. Date filters and cart state must not create indexed duplicate pages. Retired products return appropriate 404/410 or genuine replacement redirect.
- Use valid JSON-LD `Bakery` (LocalBusiness subtype) with truthful name, address, hours, phone, URL and imagery where available. Product structured data only where visible content and Google eligibility support it; offers must match visible price/availability. Do not misrepresent date-specific stock or add fake ratings. Serialize JSON-LD safely.
- Private routes, checkout, admin and account must not be indexed. Auth protects private content; robots.txt is not security. Token pages use noindex, no-store, no-referrer; avoid token leakage in telemetry/third-party assets. Use appropriate meta robots or X-Robots-Tag. Do not rely on disallow alone to prevent indexing.
- **Demo safety:** fictional bakery deployment must be noindex by default across all pages (and preferably access-controlled preview if appropriate). Keep public SEO implementation testable in a local production-like configuration. Enable indexing only for a real deployment with accurate business data and explicit opt-in (`SEO_INDEXABLE=true`). No fictional Google Business Profile, fake address or fake reviews. Use separate canonical production URL.
- Optimize images, fonts and JS payload. Aim for LCP <=2.5s, INP <=200ms, CLS <=0.1 at p75 in real usage; use Lighthouse as a lab check, not proof of field performance. Test mobile layout, SSR content, canonical, sitemap, robots, structured data and private route headers. Document Google Search Console sitemap submission and verified Google Business Profile setup for a real owner. Do not claim these external steps completed.

## Security and operations
Server-side auth/authorization on every admin action; secure cookies, rate limits on login and public mutations, validated inputs, safe errors. Use a shared-store or platform rate limiter for multi-instance deployment if needed; do not add Redis just for demo. CSRF protection appropriate to mutation mechanism. Secrets only via env; `.env.example` contains placeholders. Demo credentials only for isolated synthetic data, never production; document reset process. Apply migrations explicitly; avoid destructive automatic reseeding. CI: install locked deps, lint, typecheck, unit/integration tests, build; run Playwright against seeded environment. Provide Docker Compose for local PostgreSQL and straightforward setup commands. Deploy using an existing platform or VPS; do not invent a URL or credentials.

## Seed data
Fictional bakery, relative dates, Czech UI. Example reservation capacities: kváskový chléb 72 (95 Kč), žitný 36 (110 Kč), špaldový 24 (125 Kč), rohlík 200 (5 Kč), houska 100 (8 Kč), croissant 60 (55 Kč), koláč 60 (45 Kč), bageta 40 (35 Kč). Seed plausible online and phone orders, one near-capacity product, and varied pickup windows and statuses. Compute all displayed totals from DB. Use licensed assets and record attribution if required.

## Acceptance tests
- Guest orders bread; admin sees reservation and exact updated production totals; phone order uses same capacity; mark ready and collected; guest sees status.
- Concurrent requests for last item cannot both succeed; multi-item failure leaves no partial reservation; retries do not duplicate orders.
- Cancellation before cutoff releases capacity; after cutoff rules preserve committed production; collected/no-show items do not release capacity. Invalid date/window, negative quantity, forged price and unauthorized admin requests rejected.
- Date changes revalidate cart; timezone/cutoff tests; capacity edits cannot undercut existing reservations; historical prices remain unchanged.
- Print plan readable; mobile checkout and tablet admin usable; all visible actions work.
- Verify structured logs and correlation on success and controlled failure; no PII/token in logs or SDK payloads; health endpoint returns 503 on DB failure; telemetry disabled does not break app.
- Verify HTML without JS contains catalog content, unique metadata, valid JSON-LD when truthful data exists, sitemap excludes private routes, demo noindex and private cache headers.
- P1 features require targeted tests for recurring idempotency/conflicts, locked plan deltas, and payment holds/webhook replay if implemented.

## Implementation order and definition of done
1. Scaffold, schema, auth, seed, local setup, logger/instrumentation foundation.
2. Core vertical slice: catalog -> reservation -> production plan -> pickup, including phone entry.
3. Capacity/cutoff/concurrency correctness, print view, integration tests.
4. Public product pages, SEO/privacy checks, error reporting/health, responsive polish.
5. P1 only if time permits; deploy and verify actual demo.

README must include problem, solution, architecture, setup/env/migrations, test commands, demo URL and credentials if actually deployed, observability configuration and a sample debugging workflow, SEO launch checklist, known limitations and trade-offs. Include a short demo script. Keep the final submission focused on the operational problem, not infrastructure. A fully working P0 is better than a partially working P1.

## Reference documentation
- https://nextjs.org/docs/app/guides/instrumentation
- https://opentelemetry.io/docs/
- https://docs.sentry.io/platforms/javascript/guides/nextjs/
- https://developers.google.com/search/docs/appearance/structured-data/local-business
- https://schema.org/Bakery
