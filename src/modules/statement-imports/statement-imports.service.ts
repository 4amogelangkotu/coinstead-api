import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { getAnthropicClient } from "../../config/anthropic";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

const ExtractedTransactionSchema = z.object({
  date: z.string().describe("Transaction date in YYYY-MM-DD format"),
  description: z.string().describe("A short, human-readable description of the transaction"),
  amount: z.number().positive().describe("The absolute value of the transaction amount, always positive"),
  type: z.enum(["INCOME", "EXPENSE"]).describe("INCOME for money in, EXPENSE for money out"),
  suggestedCategory: z
    .string()
    .nullable()
    .describe("One of the provided existing category names that best matches this transaction, or null if none fit"),
});

const StatementExtractionSchema = z.object({
  transactions: z.array(ExtractedTransactionSchema),
});

export interface StatementTransactionPreview {
  date: string;
  description: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  categoryId: string | null;
  categoryName: string | null;
  isDuplicate: boolean;
}

function toIsoDate(yyyyMmDd: string): string {
  const date = new Date(yyyyMmDd);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(422, `Statement contained an unparsable date: "${yyyyMmDd}"`);
  }
  return date.toISOString();
}

export async function parseStatement(
  userId: string,
  accountId: string,
  pdfBuffer: Buffer
): Promise<{ accountId: string; transactions: StatementTransactionPreview[] }> {
  const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  const categories = await prisma.category.findMany({ where: { userId } });
  const categoryNames = categories.map((c) => c.name);

  const client = getAnthropicClient();
  const base64Pdf = pdfBuffer.toString("base64");

  const instructions = [
    "Extract every individual transaction line from this bank or financial statement.",
    "For each transaction, give the date (YYYY-MM-DD), a short description, the amount as a positive number, and whether it is INCOME (money in) or EXPENSE (money out).",
    categoryNames.length > 0
      ? `If a transaction clearly matches one of these existing categories, set suggestedCategory to that exact name: ${categoryNames.join(", ")}. Otherwise set suggestedCategory to null.`
      : "Set suggestedCategory to null for every transaction.",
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

  const extracted = response.parsed_output.transactions;
  if (extracted.length === 0) {
    throw new ApiError(422, "No transactions were found in this statement");
  }

  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

  const timestamps = extracted.map((t) => new Date(t.date).getTime()).filter((t) => !Number.isNaN(t));
  const rangeStart = new Date(Math.min(...timestamps));
  const rangeEnd = new Date(Math.max(...timestamps));
  rangeStart.setDate(rangeStart.getDate() - 1);
  rangeEnd.setDate(rangeEnd.getDate() + 1);

  const existingTransactions = await prisma.transaction.findMany({
    where: { userId, accountId, date: { gte: rangeStart, lte: rangeEnd } },
  });

  function findsDuplicate(day: string, amount: number, type: string) {
    return existingTransactions.some(
      (e) => e.date.toISOString().slice(0, 10) === day && Number(e.amount) === amount && e.type === type
    );
  }

  const preview: StatementTransactionPreview[] = extracted.map((t) => {
    const category = t.suggestedCategory ? categoryByName.get(t.suggestedCategory.toLowerCase()) : undefined;
    const day = t.date.slice(0, 10);
    return {
      date: toIsoDate(t.date),
      description: t.description,
      amount: t.amount,
      type: t.type,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
      isDuplicate: findsDuplicate(day, t.amount, t.type),
    };
  });

  return { accountId, transactions: preview };
}

interface CommitTransactionInput {
  date: string;
  description?: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  categoryId?: string | null;
}

export async function commitStatementImport(userId: string, accountId: string, transactions: CommitTransactionInput[]) {
  const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  const categoryIds = [...new Set(transactions.map((t) => t.categoryId).filter((id): id is string => Boolean(id)))];
  if (categoryIds.length > 0) {
    const validCount = await prisma.category.count({ where: { id: { in: categoryIds }, userId } });
    if (validCount !== categoryIds.length) throw new ApiError(404, "One or more categories not found");
  }

  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    let balanceDelta = 0;

    for (const t of transactions) {
      const row = await tx.transaction.create({
        data: {
          userId,
          accountId,
          categoryId: t.categoryId ?? undefined,
          type: t.type,
          amount: t.amount,
          description: t.description,
          date: new Date(t.date),
        },
      });
      rows.push(row);
      balanceDelta += t.type === "EXPENSE" ? -t.amount : t.amount;
    }

    await tx.account.update({ where: { id: accountId }, data: { balance: { increment: balanceDelta } } });

    return rows;
  });

  return { created: created.length, transactions: created };
}
