import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vercel.json mistakes only show up at deploy time, so pin the rules from
// Vercel's schedules docs that would break the keep-alive job.
const vercelJson = JSON.parse(readFileSync(join(__dirname, "../../vercel.json"), "utf8"));

describe("vercel.json keep-alive schedule", () => {
  const schedule = vercelJson.schedules?.["keep-alive"];

  it("runs daily, which is well inside Supabase's one-week pause window", () => {
    expect(schedule).toBeDefined();
    expect(schedule.schedule).toBe("0 6 * * *");
  });

  it("targets a private function, not a public path", () => {
    expect(schedule.function).toBe("api/keep-alive");
    expect(schedule.path).toBeUndefined();
    expect(schedule.topic).toBeUndefined();
  });

  it("gives that function the schedule trigger as its only trigger", () => {
    const fn = vercelJson.functions?.["api/keep-alive.ts"];
    expect(fn?.experimentalTriggers).toEqual([{ type: "schedule/v1beta" }]);
  });

  it("has no route or rewrite exposing the function", () => {
    expect(JSON.stringify(vercelJson.routes ?? [])).not.toContain("keep-alive");
    expect(JSON.stringify(vercelJson.rewrites ?? [])).not.toContain("keep-alive");
  });
});
