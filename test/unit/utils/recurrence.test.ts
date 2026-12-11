import { describe, expect, it } from "vitest";
import { anchorDayFor, nextOccurrence } from "../../../src/utils/recurrence";

const d = (iso: string) => new Date(iso);
const iso = (date: Date) => date.toISOString();

describe("nextOccurrence", () => {
  it("adds a day or a week, keeping the time", () => {
    expect(iso(nextOccurrence(d("2026-02-28T08:30:00.000Z"), "DAILY"))).toBe("2026-03-01T08:30:00.000Z");
    expect(iso(nextOccurrence(d("2026-12-29T08:30:00.000Z"), "WEEKLY"))).toBe("2027-01-05T08:30:00.000Z");
  });

  it("moves a mid-month monthly rule to the same day next month", () => {
    expect(iso(nextOccurrence(d("2026-01-15T08:00:00.000Z"), "MONTHLY", 15))).toBe("2026-02-15T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2026-12-15T08:00:00.000Z"), "MONTHLY", 15))).toBe("2027-01-15T08:00:00.000Z");
  });

  it("clamps a month-end rule to the last day of a short month, then returns to its anchor", () => {
    expect(iso(nextOccurrence(d("2026-01-31T08:00:00.000Z"), "MONTHLY", 31))).toBe("2026-02-28T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2026-02-28T08:00:00.000Z"), "MONTHLY", 31))).toBe("2026-03-31T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2026-03-31T08:00:00.000Z"), "MONTHLY", 31))).toBe("2026-04-30T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2026-04-30T08:00:00.000Z"), "MONTHLY", 31))).toBe("2026-05-31T08:00:00.000Z");
  });

  it("uses 29 February in leap years", () => {
    expect(iso(nextOccurrence(d("2028-01-30T08:00:00.000Z"), "MONTHLY", 30))).toBe("2028-02-29T08:00:00.000Z");
  });

  it("keeps a 29 February yearly rule on 28 February, and back to the 29th in leap years", () => {
    expect(iso(nextOccurrence(d("2028-02-29T08:00:00.000Z"), "YEARLY", 29))).toBe("2029-02-28T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2031-02-28T08:00:00.000Z"), "YEARLY", 29))).toBe("2032-02-29T08:00:00.000Z");
  });

  it("falls back to the date's own day without an anchor", () => {
    expect(iso(nextOccurrence(d("2026-01-31T08:00:00.000Z"), "MONTHLY", null))).toBe("2026-02-28T08:00:00.000Z");
    expect(iso(nextOccurrence(d("2026-01-20T08:00:00.000Z"), "MONTHLY"))).toBe("2026-02-20T08:00:00.000Z");
  });

  it("does not mutate its input", () => {
    const input = d("2026-01-31T08:00:00.000Z");
    nextOccurrence(input, "MONTHLY", 31);
    expect(iso(input)).toBe("2026-01-31T08:00:00.000Z");
  });
});

describe("anchorDayFor", () => {
  it("is the UTC day of month", () => {
    expect(anchorDayFor(d("2026-01-31T08:00:00.000Z"))).toBe(31);
    expect(anchorDayFor(d("2026-01-31T23:30:00.000Z"))).toBe(31);
  });
});
