# Infrastructure and deployment

Malé pekařství runs as one Next.js Node service and one PostgreSQL database. The web service handles the storefront, admin, sign-ins, and Stripe webhooks. PostgreSQL holds the production plan, reservations, payment holds, and loyalty state. The simulated checkout runs entirely inside the web service.

## Local interview demo

The existing workspace preview uses [127.0.0.1:3000](http://127.0.0.1:3000). For a clean local setup, use Node.js 24 and Docker Compose.

1. Copy [.env.example](../.env.example) to `.env`. Keep the Compose database URL for a fresh Compose setup. Set `SITE_URL` and `NEXTAUTH_URL` to the same origin you will open in your browser.
2. Generate `NEXTAUTH_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Keep it stable across redeploys because booking retries depend on it.
3. Set `DEMO_SEED=true`, `SEO_INDEXABLE=false`, and the two `DEMO_ADMIN_*` values. Use the credentials in [DEMO.md](DEMO.md) for a disposable local demo.
4. To demonstrate accounts, loyalty, and simulated checkout, set `RELEASE_CUSTOMER_ACCOUNTS=true`, `RELEASE_LOYALTY_CARDS=true`, `RELEASE_STRIPE_PAYMENTS=true`, and `STRIPE_DEMO_MODE=true`.
5. From the repository root, start the database, apply migrations, seed it, and start the app.

~~~sh
docker compose up -d --wait
npm ci
npm run db:migrate
npm run db:seed
npm run build
npm run start -- --hostname 127.0.0.1
~~~

In PowerShell, use `npm.cmd` if script execution blocks `npm.ps1`. Sign in to **Nastavení → Volitelné funkce** after startup and switch on each feature you plan to show. Enable **Zákaznické účty** before **Věrnostní karty**. Use `RELEASE_RECURRING=true` to show the weekly booking story. Test the walkthrough in [QA_STORIES.md](QA_STORIES.md) with one browser profile for the customer and another for the baker.

Set `DEMO_SOCIAL_LOGIN=true` and restart to add simulated Google, Seznam.cz, and Facebook sign-in to the customer account page. This setting also works on the isolated hosted demo with seeding enabled and indexing disabled.

## Hosted demo on Render

These steps use a paid Node **Web Service** with a pre-deploy migration command and dashboard shell access. Start with an isolated PostgreSQL 17 database and one web instance in the same region. [Render Next.js guide](https://render.com/docs/deploy-nextjs-app) · [Render Postgres connections](https://render.com/docs/postgresql-creating-connecting) · [Shell access](https://render.com/docs/ssh)

1. Push a commit containing the version you want to show to a branch Render can access. Render deploys the connected branch, so local changes need a commit on that branch. [Render deploys](https://render.com/docs/deploys)
2. Connect that branch to a Node Web Service. Set the commands and health check in the service settings. The build includes development dependencies because Prisma and Tailwind are build tools in this project. [Render web services](https://render.com/docs/web-services) · [Render health checks](https://render.com/docs/health-checks)

   | Setting | Value |
   | --- | --- |
   | Build Command | `npm ci --include=dev && npm run build` |
   | Pre-Deploy Command | `npm run db:migrate` |
   | Start Command | `npm run start -- --hostname 0.0.0.0 --port $PORT` |
   | Health Check Path | `/api/health/ready` |

3. Add environment variables in the dashboard. Use Render’s internal PostgreSQL URL. Add `connect_timeout=2` to the URL query string for bounded connection attempts. [Render PostgreSQL](https://render.com/docs/postgresql-creating-connecting) · [Node version configuration](https://render.com/docs/node-version)

   | Variable | Hosted demo value |
   | --- | --- |
   | `NODE_VERSION` | `24.x` to match the CI major version |
   | `DATABASE_URL` | Internal connection URL for the demo database |
   | `SITE_URL`, `NEXTAUTH_URL` | The deployed HTTPS origin shown in the dashboard |
   | `NEXTAUTH_SECRET` | A new, stable random value held in the service environment |
   | `DEMO_SEED`, `SEO_INDEXABLE` | `true`, `false` |
   | `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD` | Use the published pair in [DEMO.md](DEMO.md) to show the credentials on the sign-in pages on a disposable demo. Use a private pair for a private demo. |
   | `RELEASE_CUSTOMER_ACCOUNTS`, `RELEASE_LOYALTY_CARDS`, `RELEASE_STRIPE_PAYMENTS`, `STRIPE_DEMO_MODE` | `true` for the optional walkthroughs |

4. After the first healthy deploy, open the service’s **Shell**, run `npm run db:seed`, and sign in to enable the features from **Nastavení**. Run the seed once against the demo database to create the catalog and examples.
5. Verify the app from a separate browser. Check both health endpoints and the private page headers. Run stories 1 and 2, then one optional story before sharing the URL.

~~~sh
APP_URL=https://YOUR-SERVICE.onrender.com
curl -fsS "$APP_URL/api/health/live"
curl -fsS "$APP_URL/api/health/ready"
curl -sSI "$APP_URL/checkout"
~~~

The health responses should be 200. For checkout, expect `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`, and `Referrer-Policy: no-referrer`. A readiness 503 can indicate mismatched origins, a missing application secret, or a database issue. Find `health.configuration` or `health.readiness` in the logs using the app’s `X-Request-ID`. Use matching HTTPS origins on the host. HTTP is accepted for loopback development. The build, dependency audit, migrations, and automated tests run in [GitHub Actions](../.github/workflows/ci.yml).

## Show the demo sign-ins on a hosted site

On an isolated demo, set `DEMO_SEED=true`, `SEO_INDEXABLE=false`, and the exact published admin pair from [DEMO.md](DEMO.md) in the running Node service’s environment. Run `npm run db:seed` against that same demo database and restart the Node service. The seed preserves existing admin passwords, so verify the published login if that address already exists.

Set `RELEASE_CUSTOMER_ACCOUNTS=true` before restarting. Then enable **Zákaznické účty** in **Nastavení** to show the seeded customer sign-in alongside the admin sign-in under **Ukázkové přihlášení** on the respective sign-in pages.

## Switch the demo to the Stripe sandbox

Set `STRIPE_DEMO_MODE=false`, supply a sandbox `STRIPE_SECRET_KEY` and the signing secret `STRIPE_WEBHOOK_SECRET`, and restart. Register the hosted `/api/stripe/webhook` HTTPS endpoint for `checkout.session.completed` and `checkout.session.expired`. Use a Stripe test card to verify payment and cancellation before the interview. The app accepts Stripe test keys. [Stripe testing](https://docs.stripe.com/testing) · [Stripe webhooks](https://docs.stripe.com/webhooks)

For regular sandbox testing, schedule `npm run payments:refunds` in a Render cron job. Use the same repository and database connection, include dev dependencies, and run `npx prisma generate` as part of the cron build. Match the sandbox secret key to the web service. Simulated checkout processes its refunds locally. [Render cron jobs](https://render.com/docs/cronjobs)

## Operational checks

- Keep the interview database separate from any real bakery records. Keep demo indexing disabled and store credentials in the host’s environment. Use the host’s preview access controls where available.
- Run migrations before enabling new code. Back up any database that holds data you need to keep. Keep the app and DB in the same region and leave stock allocation to PostgreSQL transactions.
- Keep the previous working app revision available. If a release fails, restore the previous compatible app revision and inspect migration and readiness logs before retrying.
- Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` before a deployment. The browser suite uses a disposable seeded database because it creates and clears test reservations.
