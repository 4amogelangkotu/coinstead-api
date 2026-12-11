# Coinstead API

A REST API for personal budgeting: accounts, transactions, categories, budgets, recurring transactions, and spending reports — with multi-user JWT authentication.

## Stack

- Node.js + Express + TypeScript
- PostgreSQL via Prisma ORM, hosted on [Supabase](https://supabase.com)
- JWT auth (jsonwebtoken + bcrypt)
- Zod for request validation
- PDF statement import: local heuristic parser (`unpdf`, no external calls) with an optional Claude API (`@anthropic-ai/sdk`) upgrade path
- Deployed on [Vercel](https://vercel.com) as a Node.js Function (Express detected automatically)

## Getting started

```bash
npm install
cp .env.example .env   # fill in DATABASE_URL, DIRECT_URL, and JWT_SECRET
npm run prisma:migrate
npm run dev
```

`ANTHROPIC_API_KEY` is optional — statement import works without it using the local parser (see below).

The API listens on `PORT` (default `3000`) and is mounted under `/api/v1`.

### Database (Supabase)

Supabase's database is plain PostgreSQL, so Prisma connects to it exactly as it would to any other Postgres instance — only the connection string changes. In your Supabase project, go to **Settings → Database → Connection string** and set two env vars:

- `DATABASE_URL` — the **pooled** connection (port `6543`, `pgbouncer=true`). Used by the running app.
- `DIRECT_URL` — the **direct** connection (port `5432`). Used only by `prisma migrate` (the pooler doesn't support the transactions Prisma Migrate needs).

Both are wired up in `prisma/schema.prisma`. See `.env.example` for the exact format.

## Project structure

```
src/
  config/      env + Prisma client setup
  middleware/  auth guard, request validation, error handling
  modules/     one folder per domain (routes, controller, service, schema)
  routes/      aggregates all module routers
prisma/
  schema.prisma
```

## Auth

All endpoints except `/api/v1/auth/register` and `/api/v1/auth/login` require:

```
Authorization: Bearer <token>
```

## Endpoints

| Resource | Base path |
| --- | --- |
| Auth | `POST /api/v1/auth/register`, `POST /api/v1/auth/login` |
| Current user | `GET /api/v1/users/me` |
| Accounts | `GET/POST /api/v1/accounts`, `GET/PATCH/DELETE /api/v1/accounts/:id` |
| Categories | `GET/POST /api/v1/categories`, `GET/PATCH/DELETE /api/v1/categories/:id` |
| Transactions | `GET/POST /api/v1/transactions`, `GET/PATCH/DELETE /api/v1/transactions/:id` |
| Budgets | `GET/POST /api/v1/budgets` (includes spend progress), `GET/PATCH/DELETE /api/v1/budgets/:id` |
| Recurring transactions | `GET/POST /api/v1/recurring-transactions`, `GET/PATCH/DELETE /api/v1/recurring-transactions/:id`, `POST /api/v1/recurring-transactions/run` |
| Reports | `GET /api/v1/reports/spend-by-category`, `GET /api/v1/reports/monthly-summary`, `GET /api/v1/reports/net-worth` |
| Statement imports | `GET /api/v1/statement-imports/capabilities`, `POST /api/v1/statement-imports/parse` (multipart PDF upload, preview only), `POST /api/v1/statement-imports/commit` (creates the reviewed transactions) |

`POST /api/v1/recurring-transactions/run` materializes any due recurring transactions into real transactions and advances their next run date — call it from a scheduled job (e.g. a daily cron).

### Statement import (PDF → transactions)

Two extraction methods, selected per request via the `method` field (`"auto"` | `"claude"` | `"local"`, default `"auto"`):

- **`local`** (default when `ANTHROPIC_API_KEY` is unset) — `src/modules/statement-imports/local-parser.ts` extracts text with `unpdf` (chosen specifically because it has zero dependencies and works in serverless/edge runtimes — `pdf-parse`, tried first, pulls in `pdfjs-dist`'s canvas/`DOMMatrix` polyfills that crash on Vercel's Node runtime) and matches transaction lines with regex against common date formats (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD Mon YYYY`) and amounts (requires 2 decimal places). If a line has two money-like values, the last is treated as a running balance column and skipped. Category suggestions are a plain case-insensitive substring match against your existing category names. **Nothing leaves your server.** This is a best-effort heuristic — statement layouts vary a lot, so extraction quality depends on the source PDF.
- **`claude`** — sends the PDF to Claude (`claude-opus-5`) for extraction with real language understanding, including smarter category matching. Requires `ANTHROPIC_API_KEY` in `.env` (get one at [console.anthropic.com](https://console.anthropic.com)); requesting it without a key configured returns `400`. The statement content is sent to Anthropic's API — be mindful of this for sensitive financial documents.
- **`auto`** — uses `claude` if `ANTHROPIC_API_KEY` is configured, otherwise falls back to `local`.

Flow:

1. `GET /statement-imports/capabilities` — returns `{ aiAvailable: boolean }` so a client can decide whether to offer the Claude option.
2. `POST /statement-imports/parse` — multipart form with `accountId`, optional `method`, and a PDF `file` (max 4MB — kept under Vercel's 4.5MB request body limit; raise it if self-hosting elsewhere). Response is a **preview only** (includes which `method` actually ran) — nothing is saved. Each row is flagged `isDuplicate: true` if an existing transaction on the same account matches by date + amount + type.
3. `POST /statement-imports/commit` — takes `accountId` and the (client-reviewed/edited) `transactions` array and creates them in a single transaction, updating the account balance.

## Testing

```bash
npm test                  # unit tests (test/unit): pure logic, no database
npm run test:integration  # integration tests (test/integration): needs Docker
npm run test:all          # both
npm run lint              # typecheck src and tests
```

Integration tests run the real Express app against a throwaway Postgres 16 container (`coinstead-api-test-db`, port 54329). The global setup starts it, applies the migrations with `prisma migrate deploy`, and stops it afterwards; set `KEEP_TEST_DB=1` to leave it running. To use your own Postgres instead, set `TEST_DATABASE_URL`.

Every test empties the database first, so the tests refuse to start unless the database host is `localhost`, `127.0.0.1` or `::1`. They never read the Supabase `DATABASE_URL` in `.env`: the test configs set their own, and dotenv does not override a variable that is already set. Tests run with `TZ=UTC` to match Vercel.

Known bugs are pinned as `it.fails` (asserting the correct behaviour, expected to fail until fixed; change it to `it` when the fix lands) or `it.todo` where the fix needs a design decision.

## Deployment

Live at `https://coinstead-api.vercel.app` (Vercel auto-detects Express and deploys `src/app.ts` — which has both a named and default export — as a single Node.js Function; no `vercel.json` rewrites needed). `vercel.json` sets `maxDuration: 60` in case Claude-assisted parsing runs long, and declares the schedules below. Production env vars (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CRON_SECRET`) are set via `vercel env add`; `ANTHROPIC_API_KEY` is left unset, same as local, so it runs on the local parser only.

Browsers may call the API only from the web app's origins: `coinstead-web.vercel.app`, the old `personal-budgeting-web.vercel.app`, this team's Vercel deployment and preview URLs, and `localhost` (see `src/config/cors.ts`). Add others, such as a custom domain, with `CORS_ALLOWED_ORIGINS` (comma-separated). Requests without an `Origin` header, such as curl and the scheduler, are unaffected. `package.json`'s `postinstall` runs `prisma generate` so the client exists before the function bundles.

The GitHub repo is connected to the Vercel project: pushes to `main` deploy to production, and pushes to other branches build a preview. `vercel --prod` still works for a manual deploy. Database migrations do not run on deploy; run them deliberately against production.

Two schedules in `vercel.json` call routes in `src/jobs/internal.routes.ts`:

- `run-recurring`, hourly: `POST /internal/run-recurring` runs every user's due recurring rules. Each missed occurrence is written (up to 400 per rule per run) and dated on its own occurrence date; TRANSFER rules write both legs. Overlapping runs, such as the schedule and the app's "Run due now" button, never write an occurrence twice.
- `keep-alive`, daily at 06:00 Johannesburg time: `POST /internal/keep-alive` counts users and writes nothing. Supabase's free plan pauses a project after about a week with no database activity; this stops that.

Both routes check `Authorization: Bearer $CRON_SECRET` (a Sensitive production env var, sent by Vercel's scheduler) and refuse everything if that is unset.

Do not add an `api/` folder to this repo: Vercel would route every `/api/*` request to it and hide the Express app's `/api/v1` endpoints (this took production down on 11 December 2026). Check a schedule with `npx vercel@latest schedules executions list run-recurring --since 1d`, or run it now with `npx vercel@latest schedules invoke run-recurring`.

## Roadmap ideas

- Automated scheduler to call the recurring-transactions run endpoint
- Pagination on more list endpoints
- Shared/household budgets across multiple users
- Currency support beyond a single implicit currency
