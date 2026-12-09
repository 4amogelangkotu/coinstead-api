import { describe, expect, it } from "vitest";
import { financialMonthKey, financialMonthStart } from "../../../src/utils/financialMonth";

// Tests run with TZ=UTC (see vitest.config.ts), so local and UTC dates agree.
const date = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);

describe("financialMonthStart", () => {
  it("is the first of the calendar month when the cycle starts on day 1", () => {
    expect(financialMonthStart(date(2026, 8, 15, 13), 1)).toEqual(date(2026, 8, 1));
    expect(financialMonthStart(date(2026, 8, 1), 1)).toEqual(date(2026, 8, 1));
    expect(financialMonthStart(date(2026, 8, 31), 1)).toEqual(date(2026, 8, 1));
  });

  it("starts on the cycle day of the same month once that day is reached", () => {
    expect(financialMonthStart(date(2026, 8, 25), 25)).toEqual(date(2026, 8, 25));
    expect(financialMonthStart(date(2026, 8, 31), 25)).toEqual(date(2026, 8, 25));
  });

  it("starts on the cycle day of the previous month before that day", () => {
    expect(financialMonthStart(date(2026, 8, 24), 25)).toEqual(date(2026, 7, 25));
    expect(financialMonthStart(date(2026, 8, 1), 25)).toEqual(date(2026, 7, 25));
  });

  it("crosses the year boundary", () => {
    expect(financialMonthStart(date(2026, 1, 10), 25)).toEqual(date(2025, 12, 25));
  });

  it("handles the largest allowed cycle day (28) in February", () => {
    expect(financialMonthStart(date(2026, 3, 27), 28)).toEqual(date(2026, 2, 28));
    expect(financialMonthStart(date(2026, 2, 28), 28)).toEqual(date(2026, 2, 28));
  });

  it("zeroes the time and does not mutate its input", () => {
    const input = date(2026, 8, 15, 18);
    const before = input.getTime();
    const start = financialMonthStart(input, 1);
    expect(start.getHours()).toBe(0);
    expect(input.getTime()).toBe(before);
  });
});

describe("financialMonthKey", () => {
  it("names the month in which the cycle started", () => {
    expect(financialMonthKey(date(2026, 8, 15), 1)).toBe("2026-08");
    expect(financialMonthKey(date(2026, 8, 24), 25)).toBe("2026-07");
    expect(financialMonthKey(date(2026, 8, 25), 25)).toBe("2026-08");
    expect(financialMonthKey(date(2026, 1, 3), 25)).toBe("2025-12");
  });
});
