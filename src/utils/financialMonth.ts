// A "financial month" runs from cycleStartDay of one calendar month to
// cycleStartDay-1 of the next (e.g. cycleStartDay 25 -> the 25th through the
// 24th), so users paid mid-month can budget by pay cycle instead of the
// calendar month. cycleStartDay 1 (the default) reduces to the calendar
// month exactly, so this is a no-op for anyone who hasn't changed it.
export function financialMonthStart(from: Date, cycleStartDay: number): Date {
  const d = new Date(from);
  if (d.getDate() < cycleStartDay) d.setMonth(d.getMonth() - 1);
  d.setDate(cycleStartDay);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function financialMonthKey(date: Date, cycleStartDay: number): string {
  const start = financialMonthStart(date, cycleStartDay);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
}
