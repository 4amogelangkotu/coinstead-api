import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { financialMonthStart } from "../../utils/financialMonth";

function periodStart(period: string, from: Date, cycleStartDay: number): Date {
  if (period === "MONTHLY") return financialMonthStart(from, cycleStartDay);

  const d = new Date(from);
  if (period === "WEEKLY") {
    const day = d.getDay();
    d.setDate(d.getDate() - day);
  } else {
    d.setMonth(0, 1);
  }
  d.setHours(0, 0, 0, 0);
  return d;
}

function periodEnd(period: string, start: Date): Date {
  const d = new Date(start);
  if (period === "WEEKLY") d.setDate(d.getDate() + 7);
  else if (period === "MONTHLY") d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  return d;
}

export async function listBudgetsWithProgress(userId: string) {
  const [budgets, user] = await Promise.all([
    prisma.budget.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { budgetCycleStartDay: true } }),
  ]);

  const now = new Date();
  const cycleStartDay = user?.budgetCycleStartDay ?? 1;

  return Promise.all(
    budgets.map(async (budget) => {
      const start = periodStart(budget.period, now, cycleStartDay);
      const end = periodEnd(budget.period, start);

      const spent = await prisma.transaction.aggregate({
        where: {
          userId,
          categoryId: budget.categoryId,
          type: "EXPENSE",
          date: { gte: start, lt: end },
        },
        _sum: { amount: true },
      });

      const spentAmount = Number(spent._sum.amount ?? 0);
      const budgetAmount = Number(budget.amount);

      return {
        ...budget,
        currentPeriod: { start, end },
        spent: spentAmount,
        remaining: budgetAmount - spentAmount,
        percentUsed: budgetAmount > 0 ? Math.round((spentAmount / budgetAmount) * 100) : 0,
      };
    })
  );
}

export async function getBudget(userId: string, id: string) {
  const budget = await prisma.budget.findFirst({ where: { id, userId } });
  if (!budget) throw new ApiError(404, "Budget not found");
  return budget;
}

export async function createBudget(
  userId: string,
  data: { categoryId: string; amount: number; period: string; startDate?: string }
) {
  const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
  if (!category) throw new ApiError(404, "Category not found");

  return prisma.budget.create({
    data: {
      userId,
      categoryId: data.categoryId,
      amount: data.amount,
      period: data.period as never,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
    },
  });
}

export async function updateBudget(userId: string, id: string, data: { amount?: number; period?: string }) {
  await getBudget(userId, id);
  return prisma.budget.update({
    where: { id },
    data: { amount: data.amount, period: data.period as never },
  });
}

export async function deleteBudget(userId: string, id: string) {
  await getBudget(userId, id);
  await prisma.budget.delete({ where: { id } });
}
