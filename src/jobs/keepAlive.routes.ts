import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { keepDatabaseAwake } from "./keepDatabaseAwake";

// Called daily by the "keep-alive" schedule in vercel.json, which sends
// `Authorization: Bearer $CRON_SECRET`. It lives in the Express app, outside
// /api, because a separate Vercel function in an api/ folder takes over every
// /api/* route and hides the app's /api/v1 endpoints (this broke production on
// 11 December 2026). The route is public, so it refuses every request unless
// CRON_SECRET is set (at least 16 characters) and matches.
function hasValidCronSecret(authorization: string | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const keepAliveRouter = Router();

keepAliveRouter.post(
  "/internal/keep-alive",
  asyncHandler(async (req, res) => {
    if (!hasValidCronSecret(req.headers.authorization)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { users } = await keepDatabaseAwake();
    console.log(`keep-alive: database awake, ${users} users`);
    res.json({ status: "ok" });
  })
);
