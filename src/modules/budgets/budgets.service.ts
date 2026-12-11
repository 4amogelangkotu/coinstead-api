import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { financialMonthStart } from "../../utils/financialMonth";

// Periods are worked out in UTC, the zone transaction dates are stored in (a
// date picked in the app is saved as that day's UTC midnight) and the zone
// production runs in. Weeks run Monday to Sunday. Monthly budgets follow the
// user's pay-cycle day (utils/financialMonth.ts, mirrored in the web app).
export function periodStart(period: string, from: Date, cycleStartDay: number): Date {
  if (period === "MONTHLY") return financialMonthStart(from, cycleStartDay);

  const d = new Date(from);
  d.setUTCHours(0, 0, 0, 0);
  if (period === "WEEKLY") {
    const daysSinceMonday = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - daysSinceMonday);
  } else if (period === "YEARLY") {
    d.setUTCMonth(0, 1);
  }
  return d;
}

export function periodEnd(period: string, start: Date): Date {
  const d = new Date(start);
  if (period === "DAILY") d.setUTCDate(d.getUTCDate() + 1);
  else if (period === "WEEKLY") d.setUTCDate(d.getUTCDate() + 7);
  else if (period === "MONTHLY") d.setMonth(d.getMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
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

export async function listBudgetsWithProgress(userId: string, now: Date = new Date()) {
  const [budgets, user] = await Promise.all([
    prisma.budget.findMany({
      where: { userId },
      include: { categories: { include: { category: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { budgetCycleStartDay: true } }),
  ]);

  const cycleStartDay = user?.budgetCycleStartDay ?? 1;

  const windows = budgets.map((budget) => {
    // A budget counts nothing before its start date. Once started, a recurring
    // budget counts its whole current period, including days before the start
    // date that fall in it. Before then it shows the first period it will count.
    const started = now >= budget.startDate;
    const custom = budget.period === "CUSTOM";
    // A CUSTOM budget (e.g. a weekend trip) has its own fixed date range.
    const start = custom ? budget.startDate : periodStart(budget.period, started ? now : budget.startDate, cycleStartDay);
    const end = custom ? (budget.endDate ?? start) : periodEnd(budget.period, start);
    // CUSTOM's end is the user's own endDate, an inclusive endpoint (typically
    // end of day); a recurring period's end is the next period's start (exclusive).
    return { budget, started, start, end, inclusiveEnd: custom, categoryIds: budget.categories.map((bc) => bc.categoryId) };
  });

  const spentByBudget = await sumSpendByBudget(
    userId,
    windows.filter((w) => w.started && w.categoryIds.length > 0)
  );

  return windows.map(({ budget, started, start, end }) => {
    const spentAmount = spentByBudget.get(budget.id) ?? 0;
    const budgetAmount = Number(budget.amount);
    return {
      ...serialize(budget),
      started,
      currentPeriod: { start, end },
      spent: spentAmount,
      remaining: budgetAmount - spentAmount,
      percentUsed: budgetAmount > 0 ? Math.round((spentAmount / budgetAmount) * 100) : 0,
    };
  });
}

// Every budget's expense total for its own window and categories, in ONE query
// (it used to be one aggregate query per budget). Each (budget, category,
// window) row in VALUES is joined to the user's expenses and summed per budget.
async function sumSpendByBudget(
  userId: string,
  windows: { budget: { id: string }; categoryIds: string[]; start: Date; end: Date; inclusiveEnd: boolean }[]
): Promise<Map<string, number>> {
  if (windows.length === 0) return new Map();

  const rows = Prisma.join(
    windows.flatMap((w) =>
      w.categoryIds.map(
        (categoryId) =>
          Prisma.sql`(${w.budget.id}::text, ${categoryId}::text, ${w.start}::timestamp(3), ${w.end}::timestamp(3), ${w.inclusiveEnd}::boolean)`
      )
    )
  );

  const sums = await prisma.$queryRaw<{ budgetId: string; spent: Prisma.Decimal }[]>`
    SELECT w.budget_id AS "budgetId", SUM(t.amount) AS spent
    FROM (VALUES ${rows}) AS w(budget_id, category_id, start_at, end_at, inclusive_end)
    JOIN "Transaction" t ON t."categoryId" = w.category_id
    WHERE t."userId" = ${userId}
      AND t.type = 'EXPENSE'
      AND t.date >= w.start_at
      AND (t.date < w.end_at OR (w.inclusive_end AND t.date = w.end_at))
    GROUP BY w.budget_id`;

  return new Map(sums.map((s) => [s.budgetId, Number(s.spent)]));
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
    startDate?: string;
    endDate?: string | null;
  }
) {
  const existing = await findBudget(userId, id);

  // Check the dates as they will stand after this update, so a new start date
  // is compared with the stored end date (and the other way round).
  const startDate = data.startDate ? new Date(data.startDate) : existing.startDate;
  const endDate = data.endDate === undefined ? existing.endDate : data.endDate ? new Date(data.endDate) : null;
  if (endDate && endDate <= startDate) throw new ApiError(400, "endDate must be after startDate");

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
        startDate: data.startDate ? new Date(data.startDate) : undefined,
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
