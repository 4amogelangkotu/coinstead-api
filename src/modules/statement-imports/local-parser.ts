import { extractText, getDocumentProxy } from "unpdf";

export interface LocalExtractedTransaction {
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // always positive
  type: "INCOME" | "EXPENSE";
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const MONEY_PATTERN = /([-+]?\(?\d+(?:[,\s]\d{3})*\.\d{2}\)?)/g;

const SKIP_LINE_PATTERN =
  /\b(opening balance|closing balance|balance brought forward|balance carried forward|balance c\/f|balance b\/f|total|subtotal|page \d|statement period|account number|sort code|iban|swift|bic)\b/i;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function parseLeadingDate(line: string): { date: string; rest: string } | null {
  const numeric = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\s*/.exec(line);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    let year = Number(numeric[3]);
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return { date: `${year}-${pad(month)}-${pad(day)}`, rest: line.slice(numeric[0].length) };
    }
  }

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})\s*/.exec(line);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { date: `${year}-${pad(month)}-${pad(day)}`, rest: line.slice(iso[0].length) };
    }
  }

  const named = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{2,4})\s*/.exec(line);
  if (named) {
    const day = Number(named[1]);
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    let year = Number(named[3]);
    if (year < 100) year += 2000;
    if (month && day >= 1 && day <= 31) {
      return { date: `${year}-${pad(month)}-${pad(day)}`, rest: line.slice(named[0].length) };
    }
  }

  return null;
}

function parseMoney(token: string): number {
  const negative = token.startsWith("-") || (token.startsWith("(") && token.endsWith(")"));
  const digits = token.replace(/[()+\-,\s]/g, "");
  const value = Number(digits);
  return negative ? -value : value;
}

export async function extractTransactionsLocally(pdfBuffer: Buffer): Promise<LocalExtractedTransaction[]> {
  const pdf = await getDocumentProxy(new Uint8Array(pdfBuffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return extractTransactionsFromText(text);
}

// The line-by-line heuristic, split from PDF extraction so it can be tested on plain text.
export function extractTransactionsFromText(text: string): LocalExtractedTransaction[] {
  const transactions: LocalExtractedTransaction[] = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || SKIP_LINE_PATTERN.test(line)) continue;

    const dateMatch = parseLeadingDate(line);
    if (!dateMatch) continue;

    const moneyTokens = [...dateMatch.rest.matchAll(MONEY_PATTERN)];
    if (moneyTokens.length === 0) continue;

    // Statements with a running balance column list it last; the transaction
    // amount is the token immediately before it. With a single number, that's
    // the transaction amount itself.
    const amountToken = moneyTokens.length >= 2 ? moneyTokens[moneyTokens.length - 2] : moneyTokens[0];
    const signedAmount = parseMoney(amountToken[0]);
    if (signedAmount === 0 || Number.isNaN(signedAmount)) continue;

    const description = dateMatch.rest.slice(0, amountToken.index).replace(/\s+/g, " ").trim();
    if (!description) continue;

    transactions.push({
      date: dateMatch.date,
      description,
      amount: Math.abs(signedAmount),
      type: signedAmount < 0 ? "EXPENSE" : "INCOME",
    });
  }

  return transactions;
}
