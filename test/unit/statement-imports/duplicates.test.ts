import { describe, expect, it } from "vitest";
import { calendarDay, isValidTimeZone, markDuplicates } from "../../../src/modules/statement-imports/duplicates";

const SAST = "Africa/Johannesburg"; // UTC+2
const NEW_YORK = "America/New_York"; // UTC-5 in December

describe("calendarDay", () => {
  it("reads a moment in the user's own time zone", () => {
    // 23:30 UTC on 5 Dec is 01:30 on 6 Dec in South Africa.
    expect(calendarDay(new Date("2026-12-05T23:30:00.000Z"), SAST)).toBe("2026-12-06");
    expect(calendarDay(new Date("2026-12-05T23:30:00.000Z"), "UTC")).toBe("2026-12-05");
    // 03:00 UTC on 6 Dec is 22:00 on 5 Dec in New York.
    expect(calendarDay(new Date("2026-12-06T03:00:00.000Z"), NEW_YORK)).toBe("2026-12-05");
  });

  it("keeps a date-only value (exactly midnight UTC) on its own day in every zone", () => {
    const pickedDate = new Date("2026-12-06T00:00:00.000Z");
    expect(calendarDay(pickedDate, SAST)).toBe("2026-12-06");
    expect(calendarDay(pickedDate, NEW_YORK)).toBe("2026-12-06");
    expect(calendarDay(pickedDate, "Pacific/Kiritimati")).toBe("2026-12-06");
  });
});

describe("isValidTimeZone", () => {
  it("accepts IANA zones and refuses anything else", () => {
    expect(isValidTimeZone(SAST)).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Not/A_Zone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("markDuplicates", () => {
  const existing = (iso: string, amount: number | string, type = "EXPENSE") => ({ date: new Date(iso), amount, type });
  const row = (day: string, amount: number, type = "EXPENSE") => ({ day, amount, type });

  it("matches on calendar day, amount and type", () => {
    const flags = markDuplicates(
      [row("2026-12-06", 35), row("2026-12-06", 36), row("2026-12-06", 35, "INCOME"), row("2026-12-07", 35)],
      [existing("2026-12-06T00:00:00.000Z", "35.00")],
      SAST
    );
    expect(flags).toEqual([true, false, false, false]);
  });

  it("catches a manual entry made just after midnight, local time", () => {
    // Added by hand at 01:30 on 6 Dec (SAST); stored as 23:30 UTC on 5 Dec.
    const added = [existing("2026-12-05T23:30:00.000Z", 35)];
    expect(markDuplicates([row("2026-12-06", 35)], added, SAST)).toEqual([true]);
    expect(markDuplicates([row("2026-12-06", 35)], added, "UTC")).toEqual([false]);
  });

  it("lets each existing transaction cover only one statement row", () => {
    // Two R35 coffees on the statement, one already recorded: only one is a duplicate.
    const flags = markDuplicates([row("2026-12-06", 35), row("2026-12-06", 35)], [existing("2026-12-06T08:00:00.000Z", 35)], SAST);
    expect(flags).toEqual([true, false]);
  });

  it("compares amounts to the cent", () => {
    expect(markDuplicates([row("2026-12-06", 523.4)], [existing("2026-12-06T00:00:00.000Z", "523.40")], SAST)).toEqual([true]);
    expect(markDuplicates([row("2026-12-06", 523.41)], [existing("2026-12-06T00:00:00.000Z", "523.40")], SAST)).toEqual([false]);
  });
});
