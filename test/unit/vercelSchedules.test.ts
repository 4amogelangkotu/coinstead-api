import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vercel.json mistakes only show up at deploy time, so pin what the
// keep-alive job depends on.
const root = join(__dirname, "../..");
const vercelJson = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));

describe("vercel.json keep-alive schedule", () => {
  const schedule = vercelJson.schedules?.["keep-alive"];

  it("runs daily, well inside Supabase's one-week pause window", () => {
    expect(schedule).toBeDefined();
    expect(schedule.schedule).toBe("0 6 * * *");
  });

  it("calls the Express keep-alive route by POST", () => {
    expect(schedule.path).toBe("/internal/keep-alive");
    expect(schedule.requestMethod).toBe("POST");
    expect(schedule.function).toBeUndefined();
  });
});

describe("vercel.json run-recurring schedule", () => {
  const schedule = vercelJson.schedules?.["run-recurring"];

  it("runs hourly, so rules run within an hour of falling due", () => {
    expect(schedule).toBeDefined();
    expect(schedule.schedule).toBe("0 * * * *");
  });

  it("calls the Express run-recurring route by POST", () => {
    expect(schedule.path).toBe("/internal/run-recurring");
    expect(schedule.requestMethod).toBe("POST");
  });
});

describe("Vercel routing", () => {
  // Regression: on 11 December 2026 an api/ folder (a separate scheduled
  // function) made Vercel route every /api/* request to that folder, so all of
  // the Express app's /api/v1 endpoints returned 404 in production.
  it("has no api/ folder that would shadow the app's /api/v1 routes", () => {
    expect(existsSync(join(root, "api"))).toBe(false);
  });
});
