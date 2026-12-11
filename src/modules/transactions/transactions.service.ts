import { randomUUID } from "crypto";
import { Account, Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { accountBalanceDelta } from "../../utils/accountLiability";

function balanceDelta(type: string, amount: number) {
  return type === "EXPENSE" ? -amount : amount;
}

function buildTransactionOrderBy(
  sortBy: string | undefined,
  sortDir: "asc" | "desc"
): Prisma.TransactionOrderByWithRelationInput {
  switch (sortBy) {
    case "description":
      return { description: sortDir };
    case "account":
      return { account: { name: sortDir } };
    case "category":
      return { category: { name: sortDir } };
    case "type":
      return { type: sortDir };
    case "amount":
      return { amount: sortDir };
    default:
      return { date: sortDir };
  }
}

export async function listTransactions(
  userId: string,
  filters: {
    accountId?: string;
    categoryId?: string;
    type?: string;
    search?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  }
) {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 25;
  const sortDir = filters.sortDir ?? (filters.sortBy ? "asc" : "desc");

  const where: Prisma.TransactionWhereInput = {
    userId,
    accountId: filters.accountId,
    categoryId: filters.categoryId,
    type: filters.type as never,
    description: filters.search ? { contains: filters.search, mode: "insensitive" } : undefined,
    date: {
      gte: filters.from ? new Date(filters.from) : undefined,
      lte: filters.to ? new Date(filters.to) : undefined,
    },
  };

  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: buildTransactionOrderBy(filters.sortBy, sortDir),
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.transaction.count({ where }),
  ]);

  return { items, total, page, pageSize };
}

export async function getTransaction(userId: string, id: string) {
  const transaction = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!transaction) throw new ApiError(404, "Transaction not found");
  return transaction;
}

export async function createTransaction(
  userId: string,
  data: { accountId: string; categoryId?: string; type: string; amount: number; description?: string; date?: string }
) {
  const account = await prisma.account.findFirst({ where: { id: data.accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  if (data.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
    if (!category) throw new ApiError(404, "Category not found");
  }

  return prisma.$transaction(async (tx) => {
    const transaction = await tx.transaction.create({
      data: {
        userId,
        accountId: data.accountId,
        categoryId: data.categoryId,
        type: data.type as never,
        amount: data.amount,
        description: data.description,
        date: data.date ? new Date(data.date) : undefined,
      },
    });

    await tx.account.update({
      where: { id: data.accountId },
      data: { balance: { increment: accountBalanceDelta(account.type, balanceDelta(data.type, data.amount)) } },
    });

    return transaction;
  });
}

export async function updateTransaction(
  userId: string,
  id: string,
  data: { categoryId?: string | null; description?: string; date?: string }
) {
  const existing = await getTransaction(userId, id);

  if (data.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
    if (!category) throw new ApiError(404, "Category not found");
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: {
      categoryId: data.categoryId,
      description: data.description,
      date: data.date ? new Date(data.date) : undefined,
    },
  });
}

export async function deleteTransaction(userId: string, id: string) {
  const existing = await getTransaction(userId, id);

  if (existing.transferGroupId) {
    const sibling = await prisma.transaction.findFirst({
      where: { userId, transferGroupId: existing.transferGroupId, id: { not: existing.id } },
    });

    const [existingAccount, siblingAccount] = await Promise.all([
      prisma.account.findFirst({ where: { id: existing.accountId } }),
      sibling ? prisma.account.findFirst({ where: { id: sibling.accountId } }) : Promise.resolve(null),
    ]);

    await prisma.$transaction(async (tx) => {
      await tx.transaction.delete({ where: { id: existing.id } });
      const existingRawDelta = existing.transferDirection === "OUT" ? -Number(existing.amount) : Number(existing.amount);
      await tx.account.update({
        where: { id: existing.accountId },
        data: { balance: { increment: -accountBalanceDelta(existingAccount!.type, existingRawDelta) } },
      });

      if (sibling && siblingAccount) {
        await tx.transaction.delete({ where: { id: sibling.id } });
        const siblingRawDelta = sibling.transferDirection === "OUT" ? -Number(sibling.amount) : Number(sibling.amount);
        await tx.account.update({
          where: { id: sibling.accountId },
          data: { balance: { increment: -accountBalanceDelta(siblingAccount.type, siblingRawDelta) } },
        });
      }
    });
    return;
  }

  const account = await prisma.account.findFirst({ where: { id: existing.accountId } });
  await prisma.$transaction(async (tx) => {
    await tx.transaction.delete({ where: { id: existing.id } });
    await tx.account.update({
      where: { id: existing.accountId },
      data: { balance: { increment: -accountBalanceDelta(account!.type, balanceDelta(existing.type, Number(existing.amount))) } },
    });
  });
}

export async function createTransfer(
  userId: string,
  data: { fromAccountId: string; toAccountId: string; amount: number; description?: string; date?: string }
) {
  if (data.fromAccountId === data.toAccountId) {
    throw new ApiError(400, "Cannot transfer to the same account");
  }

  const [fromAccount, toAccount] = await Promise.all([
    prisma.account.findFirst({ where: { id: data.fromAccountId, userId } }),
    prisma.account.findFirst({ where: { id: data.toAccountId, userId } }),
  ]);
  if (!fromAccount) throw new ApiError(404, "Source account not found");
  if (!toAccount) throw new ApiError(404, "Destination account not found");

  return prisma.$transaction((tx) =>
    writeTransferLegs(tx, {
      userId,
      fromAccount,
      toAccount,
      amount: data.amount,
      description: data.description,
      date: data.date ? new Date(data.date) : undefined,
    })
  );
}

/**
 * Writes both legs of a transfer (OUT on the source, IN on the destination,
 * sharing a transferGroupId) and moves both balances. Call it inside a Prisma
 * interactive transaction. Used by POST /transactions/transfer and by
 * recurring TRANSFER rules, so the two can never disagree.
 */
export async function writeTransferLegs(
  tx: Prisma.TransactionClient,
  data: {
    userId: string;
    fromAccount: Pick<Account, "id" | "name" | "type">;
    toAccount: Pick<Account, "id" | "name" | "type">;
    amount: number;
    description?: string;
    date?: Date;
  }
) {
  const { userId, fromAccount, toAccount, amount, date } = data;
  const transferGroupId = randomUUID();

  const [outLeg, inLeg] = await Promise.all([
    tx.transaction.create({
      data: {
        userId,
        accountId: fromAccount.id,
        type: "TRANSFER",
        amount,
        description: data.description ?? `Transfer to ${toAccount.name}`,
        date,
        transferGroupId,
        transferDirection: "OUT",
      },
    }),
    tx.transaction.create({
      data: {
        userId,
        accountId: toAccount.id,
        type: "TRANSFER",
        amount,
        description: data.description ?? `Transfer from ${fromAccount.name}`,
        date,
        transferGroupId,
        transferDirection: "IN",
      },
    }),
  ]);

  await Promise.all([
    tx.account.update({
      where: { id: fromAccount.id },
      data: { balance: { increment: accountBalanceDelta(fromAccount.type, -amount) } },
    }),
    tx.account.update({
      where: { id: toAccount.id },
      data: { balance: { increment: accountBalanceDelta(toAccount.type, amount) } },
    }),
  ]);

  return { outLeg, inLeg };
}
