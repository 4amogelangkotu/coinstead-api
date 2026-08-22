import { prisma } from "../../config/db";
import { financialMonthKey } from "../../utils/financialMonth";
import { isLiabilityAccountType } from "../../utils/accountLiability";

interface Range {
  from?: string;
  to?: string;
  accountId?: string;
}

function dateFilter(range: Range) {
  return {
    gte: range.from ? new Date(range.from) : undefined,
    lte: range.to ? new Date(range.to) : undefined,
  };
}

export async function spendByCategory(userId: string, range: Range) {
  const grouped = await prisma.transaction.groupBy({
    by: ["categoryId"],
    where: { userId, type: "EXPENSE", date: dateFilter(range), accountId: range.accountId },
    _sum: { amount: true },
  });

  const categories = await prisma.category.findMany({
    where: { id: { in: grouped.map((g) => g.categoryId).filter((id): id is string => id !== null) } },
  });
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  return grouped
    .map((g) => ({
      categoryId: g.categoryId,
      categoryName: g.categoryId ? categoryById.get(g.categoryId)?.name ?? "Unknown" : "Uncategorized",
      total: Number(g._sum.amount ?? 0),
    }))
    .sort((a, b) => b.total - a.total);
}

export async function monthlySummary(userId: string, range: Range) {
  const [transactions, user] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, date: dateFilter(range), accountId: range.accountId },
      select: { amount: true, type: true, date: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { budgetCycleStartDay: true } }),
  ]);

  const cycleStartDay = user?.budgetCycleStartDay ?? 1;
  const byMonth = new Map<string, { income: number; expense: number }>();

  for (const t of transactions) {
    const key = financialMonthKey(t.date, cycleStartDay);
    const entry = byMonth.get(key) ?? { income: 0, expense: 0 };
    if (t.type === "INCOME") entry.income += Number(t.amount);
    else if (t.type === "EXPENSE") entry.expense += Number(t.amount);
    byMonth.set(key, entry);
  }

  return Array.from(byMonth.entries())
    .map(([month, { income, expense }]) => ({ month, income, expense, net: income - expense }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export async function netWorth(userId: string) {
  const accounts = await prisma.account.findMany({ where: { userId }, select: { balance: true, type: true } });

  let totalAssets = 0;
  let totalLiabilities = 0;
  for (const a of accounts) {
    const balance = Number(a.balance);
    if (isLiabilityAccountType(a.type)) totalLiabilities += balance;
    else totalAssets += balance;
  }

  return { netWorth: totalAssets - totalLiabilities, totalAssets, totalLiabilities };
}
