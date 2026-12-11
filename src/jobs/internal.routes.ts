import { timingSafeEqual } from "node:crypto";
import { NextFunction, Request, Response, Router } from "express";
import { runDueRecurringTransactions } from "../modules/recurring/recurring.service";
import { asyncHandler } from "../utils/asyncHandler";
import { keepDatabaseAwake } from "./keepDatabaseAwake";

// Routes called by the schedules in vercel.json, which send
// `Authorization: Bearer $CRON_SECRET`. They live in the Express app, outside
// /api, because a separate Vercel function in an api/ folder takes over every
// /api/* route and hides the app's /api/v1 endpoints (this broke production on
// 11 December 2026). The routes are public, so they refuse every request unless
// CRON_SECRET is set (at least 16 characters) and matches.
function hasValidCronSecret(authorization: string | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function requireCronSecret(req: Request, res: Response, next: NextFunction) {
  if (!hasValidCronSecret(req.headers.authorization)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

export const internalRouter = Router();

// Daily: stops Supabase's free plan pausing the project after a quiet week.
internalRouter.post(
  "/internal/keep-alive",
  requireCronSecret,
  asyncHandler(async (_req, res) => {
    const { users } = await keepDatabaseAwake();
    console.log(`keep-alive: database awake, ${users} users`);
    res.json({ status: "ok" });
  })
);

// Hourly: runs every user's due recurring rules, catching up missed periods.
// Responds with counts only; the transactions themselves stay private.
internalRouter.post(
  "/internal/run-recurring",
  requireCronSecret,
  asyncHandler(async (_req, res) => {
    const { transactions, skipped } = await runDueRecurringTransactions();
    console.log(`run-recurring: ${transactions.length} transactions created, ${skipped.length} rules skipped`);
    res.json({ status: "ok", created: transactions.length, skipped: skipped.length });
  })
);
