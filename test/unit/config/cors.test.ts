import { describe, expect, it } from "vitest";
import { isAllowedOrigin, parseExtraOrigins } from "../../../src/config/cors";

describe("isAllowedOrigin", () => {
  it.each([
    "https://coinstead-web.vercel.app",
    "https://personal-budgeting-web.vercel.app",
    // Vercel deployment and preview URLs for this team's projects.
    "https://coinstead-8zo9y3hgj-amogelang-kotus-projects.vercel.app",
    "https://coinstead-web-git-fix-cors-amogelang-kotus-projects.vercel.app",
    // Local development on any port.
    "http://localhost:3001",
    "http://localhost",
    "http://127.0.0.1:5173",
  ])("allows %s", (origin) => {
    expect(isAllowedOrigin(origin)).toBe(true);
  });

  it.each([
    "https://evil.example",
    // Lookalikes of allowed origins.
    "http://coinstead-web.vercel.app",
    "https://coinstead-web.vercel.app.evil.example",
    "https://evil-coinstead-web.vercel.app",
    "https://coinstead-x-amogelang-kotus-projects.vercel.app.evil.example",
    "https://evil-amogelang-kotus-projects.vercel.app",
    "https://coinstead-x-someone-else-projects.vercel.app",
    "https://localhost:3001",
    "http://localhost.evil.example",
    "null",
  ])("refuses %s", (origin) => {
    expect(isAllowedOrigin(origin)).toBe(false);
  });

  it("allows extra exact origins from configuration", () => {
    const extra = parseExtraOrigins(" https://coinstead.example , https://app.coinstead.example/ ,, ");
    expect(extra).toEqual(["https://coinstead.example", "https://app.coinstead.example"]);
    expect(isAllowedOrigin("https://app.coinstead.example", extra)).toBe(true);
    expect(isAllowedOrigin("https://other.coinstead.example", extra)).toBe(false);
  });
});
