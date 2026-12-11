// Date arithmetic for recurring transactions. Everything is in UTC, matching
// how dates are stored and how production (Vercel) runs.

function daysInMonthUTC(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * The occurrence after `date` for a rule of `frequency`.
 *
 * Monthly and yearly rules land on `anchorDay` (the day of month the rule was
 * set up for), clamped to the last day of a shorter month. Keeping the anchor
 * separate from the date is what stops a month-end rule drifting:
 * 31 Jan -> 28 Feb -> 31 Mar, not 28 Feb -> 28 Mar, and never 31 Jan -> 3 Mar.
 * Without an anchor (rules created before it existed), the date's own day is used.
 */
export function nextOccurrence(date: Date, frequency: string, anchorDay?: number | null): Date {
  if (frequency === "DAILY" || frequency === "WEEKLY") {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + (frequency === "DAILY" ? 1 : 7));
    return next;
  }

  const monthsAhead = frequency === "MONTHLY" ? 1 : 12;
  const day = anchorDay ?? date.getUTCDate();
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + monthsAhead);
  next.setUTCDate(Math.min(day, daysInMonthUTC(next.getUTCFullYear(), next.getUTCMonth())));
  return next;
}

/** The day of month (1-31, UTC) a monthly or yearly rule starting on `date` is anchored to. */
export function anchorDayFor(date: Date): number {
  return date.getUTCDate();
}
