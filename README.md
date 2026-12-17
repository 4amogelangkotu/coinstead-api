# Coinstead API

The API behind Coinstead, a household money app: accounts and transfers, transactions and categories, budgets, savings goals, recurring transactions that run on their own, shopping lists, spending reports, and bank statement import (PDF or CSV) with category rules. Multi-user, with JWT authentication.

## Stack

- Node.js + Express + TypeScript
- PostgreSQL via Prisma ORM, hosted on [Supabase](https://supabase.com)
- JWT auth (jsonwebtoken + bcrypt)
- Zod for request validation
- Statement import: CSV parser and local PDF parser (`unpdf`), neither making external calls, with an optional Claude API (`@anthropic-ai/sdk`) upgrade path
- Vitest for unit and integration tests
- Deployed on [Vercel](https://vercel.com) as a Node.js Function (Express detected automatically)

## Getting started

```bash
npm install
cp .env.example .env   # fill in DATABASE_URL, DIRECT_URL, and JWT_SECRET
npm run prisma:migrate
npm run dev
```

`ANTHROPIC_API_KEY` is optional — statement import works without it using the local parser (see below).

**Mind which database `.env` points at.** If it holds the production Supabase connection strings, `npm run dev` reads and writes real data, and `npm run prisma:migrate` (`prisma migrate dev`) runs against production and can offer to reset it. Use a separate development database for `migrate dev`; apply migrations to production only with `npx prisma migrate deploy`.

The API listens on `PORT` (default `3000`) and is mounted under `/api/v1`.

### Database (Supabase)

Supabase's database is plain PostgreSQL, so Prisma connects to it exactly as it would to any other Postgres instance — only the connection string changes. In your Supabase project, go to **Settings → Database → Connection string** and set two env vars:

- `DATABASE_URL` — the **pooled** connection (port `6543`, `pgbouncer=true`). Used by the running app.
- `DIRECT_URL` — the **direct** connection (port `5432`). Used only by `prisma migrate` (the pooler doesn't support the transactions Prisma Migrate needs).

Both are wired up in `prisma/schema.prisma`. See `.env.example` for the exact format.

## Project structure

```
src/
  config/      env, Prisma client, CORS and Anthropic client setup
  jobs/        routes the Vercel schedules call (recurring runs, keep-alive)
  middleware/  auth guard, request validation, error handling
  modules/     one folder per domain (routes, controller, service, schema)
  routes/      aggregates all module routers
  utils/       shared rules: liability signs, financial months, recurrence dates
  docs/        openapi.json, served at /docs
prisma/
  schema.prisma
  migrations/
test/
  unit/        pure logic, no database
  integration/ the real app against a throwaway Postgres
```

## Auth

All endpoints except `/api/v1/auth/register` and `/api/v1/auth/login` require:

```
Authorization: Bearer <token>
```

Tokens expire after `JWT_EXPIRES_IN` (default `1d`) and can be revoked early. Each user has a `tokenVersion`, carried in every token as `ver`; `requireAuth` refuses a token whose version no longer matches ("This session has been signed out"). Changing the password or calling `POST /users/me/sign-out-everywhere` raises the version, signing out every session at once; a password change returns a fresh token for the caller. Tokens without `ver`, issued before this existed, count as version 0. A 401 on a signed-in request always means the session has ended: a wrong current password on a password change is a 400.

### Rate limiting

Login and registration are rate limited to slow down password guessing:

| Route | Limit |
| --- | --- |
| `POST /auth/login` | 30 attempts per IP address and 10 per email in 15 minutes (successful logins count too) |
| `POST /auth/register` | 10 sign-ups per IP address per hour |

Over the limit, the API answers `429` with a `Retry-After` header and a message such as "Too many attempts. Try again in 15 minutes." Requests that fail validation are not counted.

The counts live in Postgres (`RateLimitBucket`, one row per key, updated in a single atomic statement), because on Vercel several function instances run at once and a counter in memory would start from zero on each. The caller's IP comes from Vercel's `x-vercel-forwarded-for`/`x-real-ip` headers, which Vercel overwrites so clients can't fake them; off Vercel the socket address is used. If the count can't be read, for example before the migration has been applied, the request is let through and the error logged, so a database problem never locks everyone out. Code: `src/middleware/rateLimit.ts`; the limits are in `src/modules/auth/auth.routes.ts`.

## Endpoints

All paths below are under `/api/v1`. `/docs` serves the full OpenAPI reference (`/docs.json` for the raw spec).

| Resource | Routes |
| --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login` |
| Current user | `GET/PATCH /users/me`, `POST /users/me/change-password`, `POST /users/me/sign-out-everywhere`, `GET /users/me/export` (everything you own, as JSON) |
| Accounts | `GET/POST /accounts`, `GET/PATCH/DELETE /accounts/:id` |
| Categories | `GET/POST /categories`, `GET/PATCH/DELETE /categories/:id` |
| Category rules | `GET/POST /category-rules`, `PATCH/DELETE /category-rules/:id`, `POST /category-rules/generate-from-history` |
| Transactions | `GET/POST /transactions`, `GET/PATCH/DELETE /transactions/:id`, `POST /transactions/transfer` |
| Budgets | `GET/POST /budgets` (the list includes spend for the current period), `GET/PATCH/DELETE /budgets/:id` |
| Savings goals | `GET/POST /savings-goals`, `GET/PATCH/DELETE /savings-goals/:id` |
| Recurring transactions | `GET/POST /recurring-transactions`, `GET/PATCH/DELETE /recurring-transactions/:id`, `POST /recurring-transactions/run` |
| Shopping lists | `GET/POST /shopping-lists`, `GET/PATCH/DELETE /shopping-lists/:id`, `POST /shopping-lists/:id/items`, `PATCH/DELETE /shopping-lists/:id/items/:itemId`, `POST /shopping-lists/:id/items/clear-checked` |
| Reports | `GET /reports/spend-by-category`, `GET /reports/monthly-summary`, `GET /reports/net-worth` |
| Statement imports | `GET /statement-imports/capabilities`, `POST /statement-imports/parse` (PDF or CSV upload, preview only), `POST /statement-imports/commit` (saves the reviewed rows) |

Due recurring rules run on their own every hour (see Deployment). `POST /recurring-transactions/run` runs the caller's due rules straight away; it is safe to call while a scheduled run is in progress.

### Statement import (PDF or CSV → transactions)

Upload a PDF or CSV bank statement (max 4MB, kept under Vercel's 4.5MB request body limit), review the preview, then commit the rows you want. The file type is decided by its extension.

**CSV.** Rows are read straight from the columns, so no extraction step is needed. The header row is matched case-insensitively against common names: a date column (`Date`, `Transaction Date`, `Posting Date`, …), a description column (`Description`, `Narrative`, `Details`, `Reference`, …), and either one signed `Amount` column (an optional `Type` column with `CR`/`DR`, `Credit`/`Debit` overrides the sign) or separate `Debit`/`Credit` (`Money Out`/`Money In`) columns. Dates may be `YYYY-MM-DD`, `YYYYMMDD`, `DD/MM/YYYY` or `MM/DD/YYYY`: when a two-number date is ambiguous, the whole file is read the way any unambiguous row proves, and day-month-year otherwise. Amounts may carry currency symbols, thousands separators or accounting-style `(brackets)`. Parser: `src/modules/statement-imports/csv-parser.ts`.

**PDF.** Two extraction methods, chosen per request with the `method` field (`"auto"` | `"claude"` | `"local"`, default `"auto"`):

- **`local`**: `src/modules/statement-imports/local-parser.ts` extracts the text with `unpdf` (no dependencies, so it runs on Vercel; `pdf-parse` crashed there) and matches lines that start with a date (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD Mon YYYY`) and contain an amount with two decimals. With two amounts on a line, the last is taken as a running balance and the one before it as the transaction. Opening/closing balance and total lines are skipped. **Nothing leaves your server.** It is a heuristic, so results depend on the statement's layout.
- **`claude`**: sends the PDF to Claude (`claude-opus-5`) for extraction and categorisation. Needs `ANTHROPIC_API_KEY`; asking for it without a key returns `400`. The statement is sent to Anthropic's API, so mind this for sensitive documents.
- **`auto`**: `claude` when `ANTHROPIC_API_KEY` is set, otherwise `local`. For a CSV, `claude` only suggests categories (one small call); if that call fails, the local suggestions are used.

**Category suggestions.** Your category rules (below) come first, whatever the method. After that, `local` suggests an existing category whose name appears in the description, then falls back to a built-in keyword list (Woolworths → Groceries, Uber → Transport, Netflix → Subscriptions, salary → Salary, …). `claude` uses Claude's suggestion; for a CSV, the local suggestions fill any row Claude leaves blank. A suggested name that isn't one of your categories yet is created when you commit.

**Duplicates.** Each preview row has `isDuplicate: true` when a transaction already on that account has the same calendar day, amount (to the cent) and type; the web app leaves those rows unticked. The parse request may send the user's IANA time zone as `timeZone` (default UTC): transactions saved with a time of day, such as ones added by hand, are matched by their date in that zone, while date-only values (stored as midnight UTC) keep their own day. Each existing transaction flags at most one row, so two identical coffees with one already recorded flag only one. Code: `src/modules/statement-imports/duplicates.ts`.

Flow:

1. `GET /statement-imports/capabilities` returns `{ aiAvailable: boolean }`, so a client can decide whether to offer the Claude option.
2. `POST /statement-imports/parse`: multipart form with `accountId`, the `file`, and optional `method` and `timeZone`. Returns a preview (including the `method` that ran); nothing is saved.
3. `POST /statement-imports/commit`: takes `accountId` and the reviewed `transactions`, creates them in one database transaction, creates any new categories, and updates the account balance.

### Category rules

A category rule says "a description containing this keyword belongs in that category", for example `Woolworths` → Groceries. Rules are matched case-insensitively as substrings, apply to every statement import whatever the method, and beat every other suggestion; if several match, the oldest rule wins. Keywords are unique per user, ignoring case.

`POST /category-rules/generate-from-history` proposes rules from transactions you have already categorised: it takes the words in their descriptions (at least 3 letters, minus common filler words and your category names), and creates a rule for each word that appears at least twice and always in the same category, most frequent first. Words that already have a rule are skipped. It returns `{ created, rules }`. Code: `src/modules/category-rules/category-rules.service.ts`.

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

Live at `https://coinstead-api.vercel.app` (Vercel auto-detects Express and deploys `src/app.ts` — which has both a named and default export — as a single Node.js Function; no `vercel.json` rewrites needed). `vercel.json` sets `maxDuration: 60` in case Claude-assisted parsing runs long, and declares the schedules below. Production env vars (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CRON_SECRET`) are set via `vercel env add`; `ANTHROPIC_API_KEY` is left unset, same as local, so it runs on the local parser only. `package.json`'s `postinstall` runs `prisma generate` so the client exists before the function bundles.

Browsers may call the API only from the web app's origins: `coinstead-web.vercel.app`, the old `personal-budgeting-web.vercel.app`, this team's Vercel deployment and preview URLs, and `localhost` (see `src/config/cors.ts`). Add others, such as a custom domain, with `CORS_ALLOWED_ORIGINS` (comma-separated). Requests without an `Origin` header, such as curl and the scheduler, are unaffected.

The GitHub repo is connected to the Vercel project: pushes to `main` deploy to production, and pushes to other branches build a preview. `vercel --prod` still works for a manual deploy. Database migrations do not run on deploy; run them deliberately against production.

Two schedules in `vercel.json` call routes in `src/jobs/internal.routes.ts`:

- `run-recurring`, hourly: `POST /internal/run-recurring` runs every user's due recurring rules. Each missed occurrence is written (up to 400 per rule per run) and dated on its own occurrence date; TRANSFER rules write both legs. Overlapping runs, such as the schedule and the app's "Run due now" button, never write an occurrence twice.
- `keep-alive`, daily at 06:00 Johannesburg time: `POST /internal/keep-alive` counts users, which stops Supabase's free plan pausing the project after about a week with no database activity. It also deletes rate-limit counts whose window started more than a day ago; a failed clean-up never fails the keep-alive.

Both routes check `Authorization: Bearer $CRON_SECRET` (a Sensitive production env var, sent by Vercel's scheduler) and refuse everything if that is unset.

Do not add an `api/` folder to this repo: Vercel would route every `/api/*` request to it and hide the Express app's `/api/v1` endpoints (this took production down on 11 December 2026). Check a schedule with `npx vercel@latest schedules executions list run-recurring --since 1d`, or run it now with `npx vercel@latest schedules invoke run-recurring`.

## Roadmap ideas

- Pagination on more list endpoints
- Shared household budgets across multiple users
- Accounts in different currencies (today each user has one currency, used for display)
- Matching transfers that appear on bank statements, so importing both sides doesn't double-count them
