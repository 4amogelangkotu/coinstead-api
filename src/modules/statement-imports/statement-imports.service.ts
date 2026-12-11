import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { getAnthropicClient } from "../../config/anthropic";
import { prisma } from "../../config/db";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { accountBalanceDelta } from "../../utils/accountLiability";
import { extractTransactionsLocally, type LocalExtractedTransaction } from "./local-parser";
import { extractTransactionsFromCsv } from "./csv-parser";
import { isValidTimeZone, markDuplicates } from "./duplicates";

export type StatementParseMethod = "auto" | "claude" | "local";

export function isClaudeAvailable(): boolean {
  return Boolean(env.anthropicApiKey);
}

const ExtractedTransactionSchema = z.object({
  date: z.string().describe("Transaction date in YYYY-MM-DD format"),
  description: z.string().describe("A short, human-readable description of the transaction"),
  amount: z.number().positive().describe("The absolute value of the transaction amount, always positive"),
  type: z.enum(["INCOME", "EXPENSE"]).describe("INCOME for money in, EXPENSE for money out"),
  suggestedCategory: z
    .string()
    .nullable()
    .describe(
      "A category name for this transaction: reuse one of the provided existing category names if it clearly fits, otherwise propose a short new category name (e.g. \"Groceries\", \"Dining\", \"Transport\"). Null only if the transaction is too generic or ambiguous to categorize."
    ),
});

const StatementExtractionSchema = z.object({
  transactions: z.array(ExtractedTransactionSchema),
});

interface RawExtractedTransaction {
  date: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  suggestedCategory: string | null;
}

export interface StatementTransactionPreview {
  date: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  categoryId: string | null;
  categoryName: string | null;
  isNewCategory: boolean;
  isDuplicate: boolean;
}

function toIsoDate(yyyyMmDd: string): string {
  const date = new Date(yyyyMmDd);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(422, `Statement contained an unparsable date: "${yyyyMmDd}"`);
  }
  return date.toISOString();
}

async function extractWithClaude(pdfBuffer: Buffer, categoryNames: string[]): Promise<RawExtractedTransaction[]> {
  const client = getAnthropicClient();
  const base64Pdf = pdfBuffer.toString("base64");

  const instructions = [
    "Extract every individual transaction line from this bank or financial statement.",
    "For each transaction, give the date (YYYY-MM-DD), a short description, the amount as a positive number, and whether it is INCOME (money in) or EXPENSE (money out).",
    categoryNames.length > 0
      ? `Assign each transaction a suggestedCategory: reuse one of these existing categories if it clearly fits (use the exact name): ${categoryNames.join(", ")}. Otherwise propose a short, sensible new category name (e.g. "Groceries", "Dining", "Transport", "Utilities", "Subscriptions", "Salary").`
      : 'Assign each transaction a suggestedCategory: propose a short, sensible category name (e.g. "Groceries", "Dining", "Transport", "Utilities", "Subscriptions", "Salary").',
    "Only set suggestedCategory to null if the transaction is too generic or ambiguous to categorize.",
    "Do not include statement summary lines, opening/closing balance lines, or subtotals as transactions.",
  ].join(" ");

  const response = await client.messages.parse({
    model: "claude-opus-5",
    max_tokens: 16000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: base64Pdf },
          },
          { type: "text", text: instructions },
        ],
      },
    ],
    output_config: { format: zodOutputFormat(StatementExtractionSchema) },
  });

  if (!response.parsed_output) {
    throw new ApiError(422, "Could not extract transactions from this statement");
  }

  return response.parsed_output.transactions;
}

function suggestCategoryLocally(description: string, categoryNames: string[]): string | null {
  const lowerDescription = description.toLowerCase();
  return categoryNames.find((name) => lowerDescription.includes(name.toLowerCase())) ?? null;
}

// Keyword fallback used when no existing category matches, so imports can still
// propose a sensible new category without an AI key configured.
const CATEGORY_KEYWORDS: Array<{ pattern: RegExp; category: string; type?: "INCOME" | "EXPENSE" }> = [
  { pattern: /woolworths|checkers|pick\s*n\s*pay|spar\b|shoprite|grocery|groceries|supermarket/i, category: "Groceries" },
  { pattern: /uber|bolt|taxi|petrol|fuel|garage|toll/i, category: "Transport" },
  { pattern: /netflix|spotify|showmax|dstv|prime video|subscription/i, category: "Subscriptions" },
  { pattern: /restaurant|cafe|coffee|kfc|mcdonald|nando|takeaway/i, category: "Dining" },
  { pattern: /electricity|municipal|water bill|utilities?|eskom/i, category: "Utilities" },
  { pattern: /\brent\b|landlord/i, category: "Rent" },
  { pattern: /insurance|assurance/i, category: "Insurance" },
  { pattern: /pharmacy|clinic|doctor|hospital|medical/i, category: "Health" },
  { pattern: /salary|payroll|\bwage/i, category: "Salary", type: "INCOME" },
  { pattern: /interest/i, category: "Interest", type: "INCOME" },
  { pattern: /bank fee|service fee|admin fee|transfer fee/i, category: "Bank Fees" },
];

function guessCategoryFromDescription(description: string, type: "INCOME" | "EXPENSE"): string | null {
  const match = CATEGORY_KEYWORDS.find((k) => k.pattern.test(description) && (!k.type || k.type === type));
  return match?.category ?? null;
}

interface CategoryRule {
  keyword: string;
  category: { name: string };
}

// User-defined rules take priority over every other categorization source (existing
// category names, the built-in keyword list, and the AI suggestion) — they're an
// explicit, intentional override, applied uniformly regardless of parse method.
// First rule to match a description wins; ties broken by creation order.
function applyCategoryRules<T extends { description: string; suggestedCategory: string | null }>(
  transactions: T[],
  rules: CategoryRule[]
): T[] {
  if (rules.length === 0) return transactions;

  return transactions.map((t) => {
    const lowerDescription = t.description.toLowerCase();
    const match = rules.find((r) => lowerDescription.includes(r.keyword.toLowerCase()));
    return match ? { ...t, suggestedCategory: match.category.name } : t;
  });
}

async function extractLocally(pdfBuffer: Buffer, categoryNames: string[]): Promise<RawExtractedTransaction[]> {
  const extracted = await extractTransactionsLocally(pdfBuffer);
  if (extracted.length === 0) {
    throw new ApiError(
      422,
      "The local parser could not find any transaction lines in this statement. It relies on common date/amount patterns and may not support this statement's layout — try the AI-assisted parser if available."
    );
  }

  return extracted.map((t) => ({
    ...t,
    suggestedCategory: suggestCategoryLocally(t.description, categoryNames) ?? guessCategoryFromDescription(t.description, t.type),
  }));
}

const CategorizationSchema = z.object({
  categories: z
    .array(z.string().nullable())
    .describe("One suggestedCategory per transaction, in the exact same order as the input list."),
});

// CSV rows are already structured, so unlike PDFs there's no need to ask Claude to
// extract them — just to categorize, which is a much smaller/cheaper call.
async function categorizeWithClaude(
  transactions: LocalExtractedTransaction[],
  categoryNames: string[]
): Promise<Array<string | null>> {
  const client = getAnthropicClient();
  const table = transactions.map((t, i) => `${i + 1}. ${t.date} | ${t.type} | ${t.amount} | ${t.description}`).join("\n");

  const instructions = [
    `Suggest a category for each of the ${transactions.length} transactions below.`,
    categoryNames.length > 0
      ? `Reuse one of these existing categories if it clearly fits (use the exact name): ${categoryNames.join(", ")}. Otherwise propose a short, sensible new category name (e.g. "Groceries", "Dining", "Transport").`
      : 'Propose a short, sensible category name for each (e.g. "Groceries", "Dining", "Transport").',
    "Only use null if a transaction is too generic or ambiguous to categorize.",
    "Return exactly one entry per transaction, in the same order as given.",
  ].join(" ");

  const response = await client.messages.parse({
    model: "claude-opus-5",
    max_tokens: 4000,
    messages: [{ role: "user", content: [{ type: "text", text: `${instructions}\n\n${table}` }] }],
    output_config: { format: zodOutputFormat(CategorizationSchema) },
  });

  const categories = response.parsed_output?.categories;
  if (!categories || categories.length !== transactions.length) {
    throw new ApiError(422, "AI categorization returned an unexpected result");
  }
  return categories;
}

async function extractFromCsv(
  csvText: string,
  categoryNames: string[],
  methodUsed: "claude" | "local"
): Promise<RawExtractedTransaction[]> {
  const rows = extractTransactionsFromCsv(csvText);
  if (rows.length === 0) {
    throw new ApiError(
      422,
      "Could not find recognizable transaction columns in this CSV. Expected a header row with columns like Date, Description, and Amount (or Debit/Credit)."
    );
  }

  if (methodUsed === "claude") {
    const claudeCategories = await categorizeWithClaude(rows, categoryNames).catch(() => rows.map(() => null));
    return rows.map((r, i) => ({
      ...r,
      suggestedCategory:
        claudeCategories[i] ?? suggestCategoryLocally(r.description, categoryNames) ?? guessCategoryFromDescription(r.description, r.type),
    }));
  }

  return rows.map((r) => ({
    ...r,
    suggestedCategory: suggestCategoryLocally(r.description, categoryNames) ?? guessCategoryFromDescription(r.description, r.type),
  }));
}

function isCsv(originalFilename: string): boolean {
  return originalFilename.toLowerCase().endsWith(".csv");
}

export async function parseStatement(
  userId: string,
  accountId: string,
  fileBuffer: Buffer,
  originalFilename: string,
  method: StatementParseMethod = "auto",
  // The user's IANA time zone, for matching hand-entered transactions to
  // statement dates (see duplicates.ts). Older clients send none: UTC.
  timeZone = "UTC"
): Promise<{ accountId: string; method: "claude" | "local"; transactions: StatementTransactionPreview[] }> {
  if (!isValidTimeZone(timeZone)) throw new ApiError(400, `Unknown time zone: "${timeZone}"`);

  const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  if (method === "claude" && !isClaudeAvailable()) {
    throw new ApiError(400, "AI-assisted parsing was requested but ANTHROPIC_API_KEY is not configured on the server");
  }

  let methodUsed: "claude" | "local";
  if (method === "local") {
    methodUsed = "local";
  } else if (method === "claude") {
    methodUsed = "claude";
  } else {
    methodUsed = isClaudeAvailable() ? "claude" : "local";
  }

  const [categories, categoryRules] = await Promise.all([
    prisma.category.findMany({ where: { userId } }),
    prisma.categoryRule.findMany({ where: { userId }, include: { category: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const categoryNames = categories.map((c) => c.name);

  const extractedRaw = isCsv(originalFilename)
    ? await extractFromCsv(fileBuffer.toString("utf-8"), categoryNames, methodUsed)
    : methodUsed === "claude"
      ? await extractWithClaude(fileBuffer, categoryNames)
      : await extractLocally(fileBuffer, categoryNames);

  if (extractedRaw.length === 0) {
    throw new ApiError(422, "No transactions were found in this statement");
  }

  const extracted = applyCategoryRules(extractedRaw, categoryRules);

  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

  const timestamps = extracted.map((t) => new Date(t.date).getTime()).filter((t) => !Number.isNaN(t));
  const rangeStart = new Date(Math.min(...timestamps));
  const rangeEnd = new Date(Math.max(...timestamps));
  // Two days either side covers every time zone's offset from UTC.
  rangeStart.setUTCDate(rangeStart.getUTCDate() - 2);
  rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 2);

  const existingTransactions = await prisma.transaction.findMany({
    where: { userId, accountId, date: { gte: rangeStart, lte: rangeEnd } },
    orderBy: { date: "asc" },
  });

  const duplicateFlags = markDuplicates(
    extracted.map((t) => ({ day: t.date.slice(0, 10), amount: t.amount, type: t.type })),
    existingTransactions,
    timeZone
  );

  const preview: StatementTransactionPreview[] = extracted.map((t, index) => {
    const category = t.suggestedCategory ? categoryByName.get(t.suggestedCategory.toLowerCase()) : undefined;
    return {
      date: toIsoDate(t.date),
      description: t.description,
      amount: t.amount,
      type: t.type,
      categoryId: category?.id ?? null,
      // Falls back to the raw suggested name when it doesn't match an existing category yet —
      // the frontend shows this as a pending new category, created on commit.
      categoryName: category?.name ?? t.suggestedCategory ?? null,
      isNewCategory: !category && Boolean(t.suggestedCategory),
      isDuplicate: duplicateFlags[index],
    };
  });

  return { accountId, method: methodUsed, transactions: preview };
}

interface CommitTransactionInput {
  date: string;
  description?: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  categoryId?: string | null;
  categoryName?: string;
}

export async function commitStatementImport(userId: string, accountId: string, transactions: CommitTransactionInput[]) {
  const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  const categoryIds = [...new Set(transactions.map((t) => t.categoryId).filter((id): id is string => Boolean(id)))];
  if (categoryIds.length > 0) {
    const validCount = await prisma.category.count({ where: { id: { in: categoryIds }, userId } });
    if (validCount !== categoryIds.length) throw new ApiError(404, "One or more categories not found");
  }

  // Resolved outside the transaction below so that interactive transaction stays short
  // (just row inserts) — find-or-create round-trips otherwise risk hitting Prisma's
  // default 5s interactive transaction timeout on larger statements.
  // Categories are unique per user by name (regardless of type), so this is keyed by name.
  const resolvedCategoryIdByName = new Map<string, string>();
  for (const t of transactions) {
    if (t.categoryId || !t.categoryName) continue;
    const key = t.categoryName.toLowerCase();
    if (resolvedCategoryIdByName.has(key)) continue;

    const existing = await prisma.category.findFirst({
      where: { userId, name: { equals: t.categoryName, mode: "insensitive" } },
    });
    const category = existing ?? (await prisma.category.create({ data: { userId, name: t.categoryName, type: t.type } }));
    resolvedCategoryIdByName.set(key, category.id);
  }

  // A single batched insert instead of one tx.transaction.create() per row — the
  // per-row loop was itself enough to trip Prisma's default 5s interactive
  // transaction timeout on larger statements (tens of rows), independent of the
  // category-resolution cost already pulled out above.
  const created = await prisma.$transaction(async (tx) => {
    const rows = await tx.transaction.createManyAndReturn({
      data: transactions.map((t) => ({
        userId,
        accountId,
        categoryId: t.categoryId ?? (t.categoryName ? resolvedCategoryIdByName.get(t.categoryName.toLowerCase()) : undefined),
        type: t.type,
        amount: t.amount,
        description: t.description,
        date: new Date(t.date),
      })),
    });

    const rawBalanceDelta = transactions.reduce((sum, t) => sum + (t.type === "EXPENSE" ? -t.amount : t.amount), 0);
    await tx.account.update({
      where: { id: accountId },
      data: { balance: { increment: accountBalanceDelta(account.type, rawBalanceDelta) } },
    });

    return rows;
  });

  return { created: created.length, transactions: created };
}
