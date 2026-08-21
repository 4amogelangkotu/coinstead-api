import type { LocalExtractedTransaction } from "./local-parser";

const HEADER_ALIASES = {
  date: ["date", "transaction date", "posting date", "value date", "trans date"],
  description: ["description", "narrative", "details", "particulars", "memo", "reference", "transaction description"],
  amount: ["amount", "value", "transaction amount"],
  debit: ["debit", "withdrawal", "money out", "out", "debit amount"],
  credit: ["credit", "deposit", "money in", "in", "credit amount"],
  type: ["type", "transaction type", "dr/cr", "dr cr"],
};

// Splits one CSV line into cells, honoring double-quoted fields (with embedded
// commas and "" as an escaped quote). Good enough for standard bank-export CSVs.
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);

  return cells.map((c) => c.trim());
}

function parseCsvText(text: string): string[][] {
  return text
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim().length > 0)
    .map(parseCsvLine);
}

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase();
}

function findColumn(headerRow: string[], aliases: string[]): number {
  return headerRow.findIndex((h) => aliases.includes(h));
}

const SLASH_DATE_PATTERN = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/;

// A two-number date like "8/1/2026" is genuinely ambiguous (day-month-year vs
// month-day-year) — it can't be resolved per row. Scan every date in the column
// first: if any row is only valid under one order (e.g. "7/25" can't be a month),
// that proves the file's convention and it's applied to every row. Falls back to
// day-month-year (the more common non-US convention) only when nothing disambiguates.
function detectSlashDateOrder(dateCells: string[]): "DMY" | "MDY" {
  let dmyPossible = true;
  let mdyPossible = true;

  for (const cell of dateCells) {
    const match = SLASH_DATE_PATTERN.exec(cell.trim());
    if (!match) continue;

    const a = Number(match[1]);
    const b = Number(match[2]);

    if (!(a >= 1 && a <= 31 && b >= 1 && b <= 12)) dmyPossible = false;
    if (!(a >= 1 && a <= 12 && b >= 1 && b <= 31)) mdyPossible = false;
  }

  if (dmyPossible && !mdyPossible) return "DMY";
  if (mdyPossible && !dmyPossible) return "MDY";
  return "DMY";
}

function parseCellDate(value: string, slashOrder: "DMY" | "MDY"): string | null {
  const str = value.trim();
  if (!str) return null;

  // Compact YYYYMMDD (no separators) — e.g. bank exports that write dates as 20260801.
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(str);
  if (compact) {
    const year = Number(compact[1]);
    const month = Number(compact[2]);
    const day = Number(compact[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const numeric = SLASH_DATE_PATTERN.exec(str);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const day = slashOrder === "DMY" ? first : second;
    const month = slashOrder === "DMY" ? second : first;
    let year = Number(numeric[3]);
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

function parseCellAmount(value: string): number | null {
  const str = value.trim();
  if (!str) return null;

  const negative = /^\(.*\)$/.test(str) || str.startsWith("-");
  const digits = str.replace(/[^0-9.]/g, "");
  if (!digits) return null;

  const num = Number(digits);
  if (Number.isNaN(num)) return null;

  return negative ? -num : num;
}

export function extractTransactionsFromCsv(csvText: string): LocalExtractedTransaction[] {
  const rows = parseCsvText(csvText);
  if (rows.length < 2) return [];

  const headerRow = rows[0].map(normalizeHeader);

  const dateCol = findColumn(headerRow, HEADER_ALIASES.date);
  const descCol = findColumn(headerRow, HEADER_ALIASES.description);
  const amountCol = findColumn(headerRow, HEADER_ALIASES.amount);
  const debitCol = findColumn(headerRow, HEADER_ALIASES.debit);
  const creditCol = findColumn(headerRow, HEADER_ALIASES.credit);
  const typeCol = findColumn(headerRow, HEADER_ALIASES.type);

  if (dateCol === -1 || descCol === -1 || (amountCol === -1 && debitCol === -1 && creditCol === -1)) {
    return [];
  }

  const slashOrder = detectSlashDateOrder(rows.slice(1).map((row) => row[dateCol] ?? ""));

  const transactions: LocalExtractedTransaction[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((c) => c === "")) continue;

    const date = parseCellDate(row[dateCol] ?? "", slashOrder);
    const description = (row[descCol] ?? "").trim();
    if (!date || !description) continue;

    let amount: number | null = null;
    let type: "INCOME" | "EXPENSE" | null = null;

    if (debitCol !== -1 || creditCol !== -1) {
      const debit = debitCol !== -1 ? parseCellAmount(row[debitCol] ?? "") : null;
      const credit = creditCol !== -1 ? parseCellAmount(row[creditCol] ?? "") : null;
      if (debit) {
        amount = Math.abs(debit);
        type = "EXPENSE";
      } else if (credit) {
        amount = Math.abs(credit);
        type = "INCOME";
      }
    } else {
      const raw = parseCellAmount(row[amountCol] ?? "");
      if (raw != null && raw !== 0) {
        amount = Math.abs(raw);
        const typeHint = typeCol !== -1 ? normalizeHeader(row[typeCol] ?? "") : "";
        if (typeHint.includes("credit") || typeHint.includes("income") || typeHint === "cr") type = "INCOME";
        else if (typeHint.includes("debit") || typeHint.includes("expense") || typeHint === "dr") type = "EXPENSE";
        else type = raw < 0 ? "EXPENSE" : "INCOME";
      }
    }

    if (amount == null || type == null) continue;

    transactions.push({ date, description, amount, type });
  }

  return transactions;
}
