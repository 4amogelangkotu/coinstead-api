import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

type SavingsGoalWithAccount = Prisma.SavingsGoalGetPayload<{ include: { account: true } }>;

// Ignores day-of-month, same convention as the frontend's savings goal calculator —
// consistent, simple, and good enough for a monthly-contribution estimate.
function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

function withProgress(goal: SavingsGoalWithAccount) {
  const currentAmount = Number(goal.account.balance);
  const targetAmount = Number(goal.targetAmount);
  const reached = currentAmount >= targetAmount;
  const remaining = Math.max(0, targetAmount - currentAmount);
  const rawPercent = targetAmount > 0 ? (currentAmount / targetAmount) * 100 : 0;

  let monthsRemaining: number | null = null;
  let requiredMonthlyContribution: number | null = null;
  let onTrack: boolean | null = null;

  if (goal.targetDate) {
    const now = new Date();
    monthsRemaining = Math.max(0, monthsBetween(now, goal.targetDate));
    requiredMonthlyContribution = reached ? 0 : monthsRemaining > 0 ? remaining / monthsRemaining : remaining;

    const totalMonths = Math.max(1, monthsBetween(goal.createdAt, goal.targetDate));
    const elapsedMonths = Math.min(totalMonths, Math.max(0, monthsBetween(goal.createdAt, now)));
    const expectedFraction = elapsedMonths / totalMonths;
    const actualFraction = targetAmount > 0 ? currentAmount / targetAmount : 1;
    onTrack = reached || actualFraction >= expectedFraction;
  }

  return {
    id: goal.id,
    accountId: goal.accountId,
    accountName: goal.account.name,
    name: goal.name,
    targetAmount,
    targetDate: goal.targetDate,
    createdAt: goal.createdAt,
    currentAmount,
    percentUsed: Math.min(100, Math.round(rawPercent)),
    remaining,
    reached,
    monthsRemaining,
    requiredMonthlyContribution,
    onTrack,
  };
}

export async function listSavingsGoals(userId: string) {
  const goals = await prisma.savingsGoal.findMany({
    where: { userId },
    include: { account: true },
    orderBy: { createdAt: "asc" },
  });
  return goals.map(withProgress);
}

export async function getSavingsGoal(userId: string, id: string) {
  const goal = await prisma.savingsGoal.findFirst({ where: { id, userId }, include: { account: true } });
  if (!goal) throw new ApiError(404, "Savings goal not found");
  return withProgress(goal);
}

export async function createSavingsGoal(
  userId: string,
  data: { accountId: string; name: string; targetAmount: number; targetDate?: string }
) {
  const account = await prisma.account.findFirst({ where: { id: data.accountId, userId } });
  if (!account) throw new ApiError(404, "Account not found");

  const goal = await prisma.savingsGoal.create({
    data: {
      userId,
      accountId: data.accountId,
      name: data.name,
      targetAmount: data.targetAmount,
      targetDate: data.targetDate ? new Date(data.targetDate) : undefined,
    },
    include: { account: true },
  });
  return withProgress(goal);
}

export async function updateSavingsGoal(
  userId: string,
  id: string,
  data: { accountId?: string; name?: string; targetAmount?: number; targetDate?: string | null }
) {
  const existing = await prisma.savingsGoal.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Savings goal not found");

  if (data.accountId) {
    const account = await prisma.account.findFirst({ where: { id: data.accountId, userId } });
    if (!account) throw new ApiError(404, "Account not found");
  }

  const goal = await prisma.savingsGoal.update({
    where: { id },
    data: {
      accountId: data.accountId,
      name: data.name,
      targetAmount: data.targetAmount,
      targetDate: data.targetDate === undefined ? undefined : data.targetDate ? new Date(data.targetDate) : null,
    },
    include: { account: true },
  });
  return withProgress(goal);
}

export async function deleteSavingsGoal(userId: string, id: string) {
  const existing = await prisma.savingsGoal.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Savings goal not found");
  await prisma.savingsGoal.delete({ where: { id } });
}
