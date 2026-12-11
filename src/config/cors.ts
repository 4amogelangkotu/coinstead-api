import type { CorsOptions } from "cors";

// Which browser origins may call the API. The API authenticates with bearer
// tokens, not cookies, so this is defence in depth rather than the main lock:
// it stops other websites' scripts reading API responses in a visitor's browser.
// Requests without an Origin header (curl, Vercel's scheduler, server-to-server)
// are not affected.

const ALLOWED_ORIGINS = new Set([
  "https://coinstead-web.vercel.app",
  // The pre-rename domain, still attached to the web project for old bookmarks.
  "https://personal-budgeting-web.vercel.app",
]);

const ALLOWED_ORIGIN_PATTERNS = [
  // Vercel deployment and preview URLs for this team's Coinstead projects, e.g.
  // coinstead-8zo9y3hgj-… and coinstead-web-git-<branch>-…
  /^https:\/\/coinstead-[a-z0-9-]+-amogelang-kotus-projects\.vercel\.app$/,
  // Local development (next dev usually lands on 3001 beside the API on 3000).
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/,
];

/** Origins added through CORS_ALLOWED_ORIGINS (comma-separated, exact), e.g. a custom domain. */
export function parseExtraOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function isAllowedOrigin(origin: string, extraOrigins: string[] = []): boolean {
  return ALLOWED_ORIGINS.has(origin) || extraOrigins.includes(origin) || ALLOWED_ORIGIN_PATTERNS.some((p) => p.test(origin));
}

const extraOrigins = parseExtraOrigins(process.env.CORS_ALLOWED_ORIGINS);

// A disallowed origin gets no CORS headers (not an error): the request is still
// answered, and the browser refuses to hand the response to the page.
export const corsOptions: CorsOptions = {
  origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin, extraOrigins)),
};
