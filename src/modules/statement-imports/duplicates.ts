// Duplicate detection for statement imports: does a statement row match a
// transaction the account already has?
//
// Statement rows carry calendar dates (YYYY-MM-DD). Stored transactions are
// one of two kinds:
// - date-only values, saved as exactly midnight UTC (statement imports,
//   recurring runs, dates picked in the app): their calendar day is their UTC day;
// - moments, saved with a time of day (a transaction added by hand without a
//   date is stamped with when it was saved): their calendar day is the day it
//   was in the user's own time zone. Reading these in UTC put a purchase added
//   at 01:30 in South Africa (23:30 UTC) on the previous day, so it was missed.

function isDateOnly(date: Date): boolean {
  return (
    date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0
  );
}

/** The YYYY-MM-DD a stored transaction falls on for a user in `timeZone`. */
export function calendarDay(date: Date, timeZone: string): string {
  if (isDateOnly(date)) return date.toISOString().slice(0, 10);
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** True for an IANA time zone name this runtime knows, such as "Africa/Johannesburg". */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function matchKey(day: string, amount: number | string, type: string): string {
  return `${day}|${Number(amount).toFixed(2)}|${type}`;
}

/**
 * Flags each statement row that matches an existing transaction on calendar
 * day, amount (to the cent) and type. Each existing transaction covers at most
 * one row: two R35 coffees on the statement with one already recorded flag
 * only the first, since flagged rows start unticked in the import preview.
 */
export function markDuplicates(
  rows: { day: string; amount: number; type: string }[],
  existing: { date: Date; amount: number | string | { toString(): string }; type: string }[],
  timeZone: string
): boolean[] {
  const unmatched = new Map<string, number>();
  for (const e of existing) {
    const key = matchKey(calendarDay(e.date, timeZone), Number(e.amount.toString()), e.type);
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }

  return rows.map((row) => {
    const key = matchKey(row.day, row.amount, row.type);
    const left = unmatched.get(key) ?? 0;
    if (left === 0) return false;
    unmatched.set(key, left - 1);
    return true;
  });
}
