import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { financialMonthStart } from "../../utils/financialMonth";

function periodStart(period: string, from: Date, cycleStartDay: number): Date {
  if (period === "MONTHLY") return financialMonthStart(from, cycleStartDay);

  const d = new Date(from);
  if (period === "WEEKLY") {
    const day = d.getDay();
    d.setDate(d.getDate() - day);
  } else if (period === "YEARLY") {
    d.setMonth(0, 1);
  }
  // DAILY needs no adjustment beyond zeroing the time below.
  d.setHours(0, 0, 0, 0);
  return d;
}

function periodEnd(period: string, start: Date): Date {
  const d = new Date(start);
  if (period === "DAILY") d.setDate(d.getDate() + 1);
  else if (period === "WEEKLY") d.setDate(d.getDate() + 7);
  else if (period === "MONTHLY") d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  return d;
}

type BudgetWithCategories = Prisma.BudgetGetPayload<{ include: { categories: { include: { category: true } } } }>;

function serialize(budget: BudgetWithCategories) {
  return {
    id: budget.id,
    name: budget.name,
    description: budget.description,
    amount: budget.amount,
    period: budget.period,
    startDate: budget.startDate,
    endDate: budget.endDate,
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
    categories: budget.categories.map((bc) => ({ id: bc.category.id, name: bc.category.name })),
  };
}

// A category may only belong to one budget at a time, so spend is never
// double-counted across two budgets' progress. Excludes the given budget
// itself (used when editing a budget's own category list).
async function findCategoriesAlreadyBudgeted(categoryIds: string[], excludeBudgetId?: string) {
  const rows = await prisma.budgetCategory.findMany({
    where: { categoryId: { in: categoryIds }, budgetId: excludeBudgetId ? { not: excludeBudgetId } : undefined },
    include: { category: true },
  });
  return rows.map((r) => r.category.name);
}

export async function listBudgetsWithProgress(userId: string) {
  const [budgets, user] = await Promise.all([
    prisma.budget.findMany({
      where: { userId },
      include: { categories: { include: { category: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { budgetCycleStartDay: true } }),
  ]);

  const now = new Date();
  const cycleStartDay = user?.budgetCycleStartDay ?? 1;

  return Promise.all(
    budgets.map(async (budget) => {
      // A CUSTOM budget (e.g. a weekend trip) has its own fixed date range instead
      // of a recurring cycle computed from "now".
      const start = budget.period === "CUSTOM" ? budget.startDate : periodStart(budget.period, now, cycleStartDay);
      const end = budget.period === "CUSTOM" ? (budget.endDate ?? start) : periodEnd(budget.period, start);
      const categoryIds = budget.categories.map((bc) => bc.categoryId);

      // CUSTOM's end is the user's own endDate (an inclusive endpoint, typically
      // end-of-day), not a computed next-cycle boundary — so it needs <= rather
      // than the exclusive < used for the recurring periods.
      const spent =
        categoryIds.length === 0
          ? null
          : await prisma.transaction.aggregate({
              where: {
                userId,
                categoryId: { in: categoryIds },
                type: "EXPENSE",
                date: budget.period === "CUSTOM" ? { gte: start, lte: end } : { gte: start, lt: end },
              },
              _sum: { amount: true },
            });

      const spentAmount = Number(spent?._sum.amount ?? 0);
      const budgetAmount = Number(budget.amount);

      return {
        ...serialize(budget),
        currentPeriod: { start, end },
        spent: spentAmount,
        remaining: budgetAmount - spentAmount,
        percentUsed: budgetAmount > 0 ? Math.round((spentAmount / budgetAmount) * 100) : 0,
      };
    })
  );
}

async function findBudget(userId: string, id: string) {
  const budget = await prisma.budget.findFirst({
    where: { id, userId },
    include: { categories: { include: { category: true } } },
  });
  if (!budget) throw new ApiError(404, "Budget not found");
  return budget;
}

export async function getBudget(userId: string, id: string) {
  return serialize(await findBudget(userId, id));
}

export async function createBudget(
  userId: string,
  data: {
    name: string;
    description?: string;
    categoryIds: string[];
    amount: number;
    period: string;
    startDate?: string;
    endDate?: string;
  }
) {
  const categories = await prisma.category.findMany({ where: { id: { in: data.categoryIds }, userId } });
  if (categories.length !== data.categoryIds.length) throw new ApiError(404, "One or more categories not found");

  const alreadyBudgeted = await findCategoriesAlreadyBudgeted(data.categoryIds);
  if (alreadyBudgeted.length > 0) {
    throw new ApiError(409, `Already part of another budget: ${alreadyBudgeted.join(", ")}`);
  }

  const budget = await prisma.budget.create({
    data: {
      userId,
      name: data.name,
      description: data.description,
      amount: data.amount,
      period: data.period as never,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
      endDate: data.endDate ? new Date(data.endDate) : undefined,
      categories: { create: data.categoryIds.map((categoryId) => ({ categoryId })) },
    },
    include: { categories: { include: { category: true } } },
  });
  return serialize(budget);
}

export async function updateBudget(
  userId: string,
  id: string,
  data: {
    name?: string;
    description?: string | null;
    categoryIds?: string[];
    amount?: number;
    period?: string;
    endDate?: string | null;
  }
) {
  await findBudget(userId, id);

  if (data.categoryIds) {
    const categories = await prisma.category.findMany({ where: { id: { in: data.categoryIds }, userId } });
    if (categories.length !== data.categoryIds.length) throw new ApiError(404, "One or more categories not found");

    const alreadyBudgeted = await findCategoriesAlreadyBudgeted(data.categoryIds, id);
    if (alreadyBudgeted.length > 0) {
      throw new ApiError(409, `Already part of another budget: ${alreadyBudgeted.join(", ")}`);
    }
  }

  const budget = await prisma.$transaction(async (tx) => {
    if (data.categoryIds) {
      await tx.budgetCategory.deleteMany({ where: { budgetId: id } });
      await tx.budgetCategory.createMany({ data: data.categoryIds.map((categoryId) => ({ budgetId: id, categoryId })) });
    }

    return tx.budget.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description,
        amount: data.amount,
        period: data.period as never,
        endDate: data.endDate === undefined ? undefined : data.endDate ? new Date(data.endDate) : null,
      },
      include: { categories: { include: { category: true } } },
    });
  });
  return serialize(budget);
}

export async function deleteBudget(userId: string, id: string) {
  await findBudget(userId, id);
  await prisma.budget.delete({ where: { id } });
}
