import { Prisma, RecurringTransaction, Transaction } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { accountBalanceDelta } from "../../utils/accountLiability";
import { anchorDayFor, nextOccurrence } from "../../utils/recurrence";
import { writeTransferLegs } from "../transactions/transactions.service";

function balanceDelta(type: string, amount: number) {
  return type === "EXPENSE" ? -amount : amount;
}

export function listRecurring(userId: string) {
  return prisma.recurringTransaction.findMany({ where: { userId }, orderBy: { nextRunDate: "asc" } });
}

export async function getRecurring(userId: string, id: string) {
  const recurring = await prisma.recurringTransaction.findFirst({ where: { id, userId } });
  if (!recurring) throw new ApiError(404, "Recurring transaction not found");
  return recurring;
}

export async function createRecurring(
  userId: string,
  data: {
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    type: string;
    amount: number;
    description?: string;
    frequency: string;
    nextRunDate: string;
  }
) {
  const account = await prisma.account.findFirst({ where: { id: data.accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  // The schema already requires toAccountId for TRANSFER and refuses it otherwise.
  if (data.toAccountId) {
    if (data.toAccountId === data.accountId) throw new ApiError(400, "Cannot transfer to the same account");
    const toAccount = await prisma.account.findFirst({ where: { id: data.toAccountId, userId } });
    if (!toAccount) throw new ApiError(404, "Destination account not found");
  }

  if (data.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
    if (!category) throw new ApiError(404, "Category not found");
  }

  const nextRunDate = new Date(data.nextRunDate);
  return prisma.recurringTransaction.create({
    data: {
      userId,
      accountId: data.accountId,
      toAccountId: data.toAccountId,
      categoryId: data.categoryId,
      type: data.type as never,
      amount: data.amount,
      description: data.description,
      frequency: data.frequency as never,
      nextRunDate,
      anchorDay: anchorDayFor(nextRunDate),
    },
  });
}

export async function updateRecurring(
  userId: string,
  id: string,
  data: { amount?: number; description?: string; frequency?: string; nextRunDate?: string; active?: boolean }
) {
  await getRecurring(userId, id);
  // Moving the next run re-anchors the rule to that date's day of month.
  const nextRunDate = data.nextRunDate ? new Date(data.nextRunDate) : undefined;
  return prisma.recurringTransaction.update({
    where: { id },
    data: {
      amount: data.amount,
      description: data.description,
      frequency: data.frequency as never,
      nextRunDate,
      anchorDay: nextRunDate ? anchorDayFor(nextRunDate) : undefined,
      active: data.active,
    },
  });
}

export async function deleteRecurring(userId: string, id: string) {
  await getRecurring(userId, id);
  await prisma.recurringTransaction.delete({ where: { id } });
}

// A rule never writes more than this many occurrences in one run, so a daily
// rule that was overdue for years cannot run the request out of time. The rest
// are picked up by the next run (the schedule runs hourly).
export const MAX_OCCURRENCES_PER_RULE_PER_RUN = 400;

// Thrown inside an occurrence's transaction when another run already claimed
// it; rolls that transaction back and stops processing the rule.
class OccurrenceAlreadyClaimed extends Error {}

export interface RecurringRunResult {
  transactions: Transaction[];
  skipped: { id: string; reason: string }[];
}

/**
 * Turns every due occurrence of every active rule into real transactions,
 * moving account balances, and advances each rule past now. A rule that is
 * several periods overdue catches up every missed occurrence, each dated on its
 * own occurrence date.
 *
 * Safe to run concurrently (the hourly schedule and the "Run due now" button):
 * each occurrence is claimed by moving the rule's nextRunDate on from the exact
 * value that was read, inside the same database transaction that writes it, so
 * two runs can never both write the same occurrence.
 *
 * Pass userId to run one user's rules (POST /recurring-transactions/run), or
 * omit it to run everyone's (the schedule). `now` and the cap are for tests.
 */
export async function runDueRecurringTransactions(
  options: { userId?: string; now?: Date; maxOccurrencesPerRule?: number } = {}
): Promise<RecurringRunResult> {
  const now = options.now ?? new Date();
  const cap = options.maxOccurrencesPerRule ?? MAX_OCCURRENCES_PER_RULE_PER_RUN;
  const due = await prisma.recurringTransaction.findMany({
    where: { userId: options.userId, active: true, nextRunDate: { lte: now } },
    orderBy: { nextRunDate: "asc" },
  });

  const result: RecurringRunResult = { transactions: [], skipped: [] };

  for (const rule of due) {
    // A TRANSFER rule from before destinations existed would write a single
    // unmatched leg. Leave it untouched (not advanced) until it is given one.
    if (rule.type === "TRANSFER" && !rule.toAccountId) {
      result.skipped.push({ id: rule.id, reason: "Transfer rule has no destination account" });
      continue;
    }

    let occurrence = rule.nextRunDate;
    for (let i = 0; i < cap && occurrence <= now; i++) {
      const next = nextOccurrence(occurrence, rule.frequency, rule.anchorDay);
      try {
        const written = await prisma.$transaction((tx) => writeOccurrence(tx, rule, occurrence, next));
        result.transactions.push(...written);
      } catch (error) {
        if (error instanceof OccurrenceAlreadyClaimed) break;
        throw error;
      }
      occurrence = next;
    }
  }

  return result;
}

async function writeOccurrence(
  tx: Prisma.TransactionClient,
  rule: RecurringTransaction,
  occurrence: Date,
  next: Date
): Promise<Transaction[]> {
  const claimed = await tx.recurringTransaction.updateMany({
    where: { id: rule.id, active: true, nextRunDate: occurrence },
    data: { nextRunDate: next },
  });
  if (claimed.count === 0) throw new OccurrenceAlreadyClaimed();

  // Read accounts inside the transaction: their type may have changed since the rule was made.
  const account = await tx.account.findUniqueOrThrow({ where: { id: rule.accountId } });

  if (rule.type === "TRANSFER") {
    const toAccount = await tx.account.findUniqueOrThrow({ where: { id: rule.toAccountId! } });
    const { outLeg, inLeg } = await writeTransferLegs(tx, {
      userId: rule.userId,
      fromAccount: account,
      toAccount,
      amount: Number(rule.amount),
      description: rule.description ?? undefined,
      date: occurrence,
    });
    return [outLeg, inLeg];
  }

  const transaction = await tx.transaction.create({
    data: {
      userId: rule.userId,
      accountId: rule.accountId,
      categoryId: rule.categoryId,
      type: rule.type,
      amount: rule.amount,
      description: rule.description ?? undefined,
      // The occurrence's own date, not the time the run happened.
      date: occurrence,
    },
  });
  await tx.account.update({
    where: { id: rule.accountId },
    data: { balance: { increment: accountBalanceDelta(account.type, balanceDelta(rule.type, Number(rule.amount))) } },
  });
  return [transaction];
}
