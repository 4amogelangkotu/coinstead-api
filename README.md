# Personal Budgeting API

A REST API for personal budgeting: accounts, transactions, categories, budgets, recurring transactions, and spending reports — with multi-user JWT authentication.

## Stack

- Node.js + Express + TypeScript
- PostgreSQL via Prisma ORM, hosted on [Supabase](https://supabase.com)
- JWT auth (jsonwebtoken + bcrypt)
- Zod for request validation

## Getting started

```bash
npm install
cp .env.example .env   # fill in DATABASE_URL, DIRECT_URL, and JWT_SECRET
npm run prisma:migrate
npm run dev
```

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

`POST /api/v1/recurring-transactions/run` materializes any due recurring transactions into real transactions and advances their next run date — call it from a scheduled job (e.g. a daily cron).

## Roadmap ideas

- Automated scheduler to call the recurring-transactions run endpoint
- Pagination on more list endpoints
- Shared/household budgets across multiple users
- Currency support beyond a single implicit currency
