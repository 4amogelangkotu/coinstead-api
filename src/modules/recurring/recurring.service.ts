import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { accountBalanceDelta } from "../../utils/accountLiability";

function balanceDelta(type: string, amount: number) {
  return type === "EXPENSE" ? -amount : amount;
}

function advance(date: Date, frequency: string): Date {
  const next = new Date(date);
  if (frequency === "DAILY") next.setDate(next.getDate() + 1);
  else if (frequency === "WEEKLY") next.setDate(next.getDate() + 7);
  else if (frequency === "MONTHLY") next.setMonth(next.getMonth() + 1);
  else next.setFullYear(next.getFullYear() + 1);
  return next;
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

  return prisma.recurringTransaction.create({
    data: {
      userId,
      accountId: data.accountId,
      categoryId: data.categoryId,
      type: data.type as never,
      amount: data.amount,
      description: data.description,
      frequency: data.frequency as never,
      nextRunDate: new Date(data.nextRunDate),
    },
  });
}

export async function updateRecurring(
  userId: string,
  id: string,
  data: { amount?: number; description?: string; frequency?: string; nextRunDate?: string; active?: boolean }
) {
  await getRecurring(userId, id);
  return prisma.recurringTransaction.update({
    where: { id },
    data: {
      amount: data.amount,
      description: data.description,
      frequency: data.frequency as never,
      nextRunDate: data.nextRunDate ? new Date(data.nextRunDate) : undefined,
      active: data.active,
    },
  });
}

export async function deleteRecurring(userId: string, id: string) {
  await getRecurring(userId, id);
  await prisma.recurringTransaction.delete({ where: { id } });
}

/**
 * Materializes every due, active recurring transaction into a real transaction,
 * updates the owning account's balance, and advances nextRunDate.
 * Intended to be triggered by a scheduled job (e.g. a daily cron) or the /run endpoint.
 */
export async function runDueRecurringTransactions(userId: string) {
  const due = await prisma.recurringTransaction.findMany({
    where: { userId, active: true, nextRunDate: { lte: new Date() } },
  });

  const accounts = await prisma.account.findMany({ where: { id: { in: due.map((r) => r.accountId) } } });
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const created = [];
  for (const recurring of due) {
    const account = accountById.get(recurring.accountId)!;
    const transaction = await prisma.$transaction(async (tx) => {
      const txn = await tx.transaction.create({
        data: {
          userId,
          accountId: recurring.accountId,
          categoryId: recurring.categoryId,
          type: recurring.type,
          amount: recurring.amount,
          description: recurring.description ?? undefined,
        },
      });

      await tx.account.update({
        where: { id: recurring.accountId },
        data: { balance: { increment: accountBalanceDelta(account.type, balanceDelta(recurring.type, Number(recurring.amount))) } },
      });

      await tx.recurringTransaction.update({
        where: { id: recurring.id },
        data: { nextRunDate: advance(recurring.nextRunDate, recurring.frequency) },
      });

      return txn;
    });

    created.push(transaction);
  }

  return created;
}
