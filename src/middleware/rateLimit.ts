import type { Request, RequestHandler } from "express";
import { prisma } from "../config/db";

// Fixed-window rate limiting, counted in Postgres. On Vercel the API runs as
// several function instances at once, so a counter kept in memory would start
// again from zero on each one; a row per key in "RateLimitBucket" gives every
// instance the same count. Each rule counts requests per key (the caller's IP
// address, or the email being signed in to) and answers 429 with Retry-After
// once a key goes over its limit within the window.

export interface RateLimitRule {
  /** Prefix for the stored key, such as "login-ip". */
  name: string;
  /** Requests allowed per key in one window. */
  limit: number;
  windowSeconds: number;
  /** What to count by. Returning undefined skips the rule for this request. */
  key: (req: Request) => string | undefined;
}

export interface BucketHit {
  /** Requests for this key in the current window, this one included. */
  count: number;
  /** Seconds until the current window ends (at least 1). */
  retryAfterSeconds: number;
}

export type HitBucket = (key: string, windowSeconds: number) => Promise<BucketHit>;

// Counts one request in a single atomic statement, so concurrent requests on
// different instances never lose a count. A window that has ended starts over
// at 1. Times are UTC timestamps without a zone, as Prisma stores DateTime.
export const hitBucket: HitBucket = async (key, windowSeconds) => {
  const rows = await prisma.$queryRaw<BucketHit[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart")
    VALUES (${key}, 1, now() AT TIME ZONE 'UTC')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."windowStart" <= (now() AT TIME ZONE 'UTC') - ${windowSeconds}::int * interval '1 second'
        THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "windowStart" = CASE
        WHEN "RateLimitBucket"."windowStart" <= (now() AT TIME ZONE 'UTC') - ${windowSeconds}::int * interval '1 second'
        THEN now() AT TIME ZONE 'UTC' ELSE "RateLimitBucket"."windowStart" END
    RETURNING "count",
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (
        "windowStart" + ${windowSeconds}::int * interval '1 second' - (now() AT TIME ZONE 'UTC')
      ))))::int AS "retryAfterSeconds"`;
  return rows[0];
};

/** The 429 message, e.g. "Too many attempts. Try again in 12 minutes." */
export function tooManyAttemptsMessage(retryAfterSeconds: number): string {
  if (retryAfterSeconds < 60) {
    const s = Math.max(1, Math.ceil(retryAfterSeconds));
    return `Too many attempts. Try again in ${s} second${s === 1 ? "" : "s"}.`;
  }
  const m = Math.ceil(retryAfterSeconds / 60);
  return `Too many attempts. Try again in ${m} minute${m === 1 ? "" : "s"}.`;
}

const firstHeaderValue = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim() || undefined;

/**
 * The caller's IP address. On Vercel the platform sets x-vercel-forwarded-for,
 * x-real-ip and x-forwarded-for to the client's address and overwrites any value
 * the client sent, so they can be trusted there. Anywhere else a client could
 * set them, so the socket's address is used instead.
 */
export function clientIp(req: Request, onVercel = Boolean(process.env.VERCEL)): string | undefined {
  if (onVercel) {
    const fromHeaders =
      firstHeaderValue(req.headers["x-vercel-forwarded-for"]) ??
      firstHeaderValue(req.headers["x-real-ip"]) ??
      firstHeaderValue(req.headers["x-forwarded-for"]);
    if (fromHeaders) return fromHeaders;
  }
  return req.socket?.remoteAddress ?? undefined;
}

/** The request body's email, trimmed and lower-cased as auth stores it. */
export function bodyEmail(req: Request): string | undefined {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" && email.trim() ? email.trim().toLowerCase() : undefined;
}

export function rateLimit(rule: RateLimitRule, hit: HitBucket = hitBucket): RequestHandler {
  return async (req, res, next) => {
    const id = rule.key(req);
    if (!id) return next();

    let result: BucketHit;
    try {
      result = await hit(`${rule.name}:${id}`, rule.windowSeconds);
    } catch (err) {
      // Fail open: if the count can't be read (the migration hasn't been
      // applied yet, or the database hiccups), let the request through rather
      // than lock everyone out of signing in.
      console.error(`rate limit "${rule.name}" skipped:`, err);
      return next();
    }

    if (result.count > rule.limit) {
      res.setHeader("Retry-After", String(result.retryAfterSeconds));
      res.status(429).json({ error: tooManyAttemptsMessage(result.retryAfterSeconds) });
      return;
    }
    next();
  };
}

/** Deletes counts whose window ended long ago. Run daily by the keep-alive schedule. */
export async function pruneRateLimitBuckets(olderThanSeconds = 24 * 60 * 60): Promise<number> {
  const { count } = await prisma.rateLimitBucket.deleteMany({
    where: { windowStart: { lt: new Date(Date.now() - olderThanSeconds * 1000) } },
  });
  return count;
}
