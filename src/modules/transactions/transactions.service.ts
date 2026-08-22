import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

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
      data: { balance: { increment: balanceDelta(data.type, data.amount) } },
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

  await prisma.$transaction(async (tx) => {
    await tx.transaction.delete({ where: { id: existing.id } });
    await tx.account.update({
      where: { id: existing.accountId },
      data: { balance: { increment: -balanceDelta(existing.type, Number(existing.amount)) } },
    });
  });
}
