import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

type SavingsGoalWithAccount = Prisma.SavingsGoalGetPayload<{ include: { account: true } }>;

// Ignores day-of-month, same convention as the frontend's savings goal calculator —
// consistent, simple, and good enough for a monthly-contribution estimate.
function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

interface Allocation {
  currentAmount: number;
  needsAllocation: boolean;
  overAllocated: boolean;
}

/**
 * How much of its account's balance a goal counts, given every goal on that
 * account (including itself). Goals with an allocatedAmount count exactly that.
 * The one goal without one takes whatever is left; with two or more such goals
 * there is no fair split, so each counts 0 and is flagged. Allocations can add
 * up to more than the balance (it moves); that is flagged, not refused.
 */
function allocate(goal: SavingsGoalWithAccount, goalsOnAccount: { allocatedAmount: Prisma.Decimal | null }[]): Allocation {
  const balance = Number(goal.account.balance);
  const allocatedTotal = goalsOnAccount.reduce((sum, g) => sum + (g.allocatedAmount === null ? 0 : Number(g.allocatedAmount)), 0);
  const unallocatedGoals = goalsOnAccount.filter((g) => g.allocatedAmount === null).length;
  const overAllocated = allocatedTotal > balance;

  if (goal.allocatedAmount !== null) {
    return { currentAmount: Number(goal.allocatedAmount), needsAllocation: false, overAllocated };
  }
  if (unallocatedGoals === 1) {
    return { currentAmount: Math.max(0, balance - allocatedTotal), needsAllocation: false, overAllocated };
  }
  return { currentAmount: 0, needsAllocation: true, overAllocated };
}

function withProgress(goal: SavingsGoalWithAccount, goalsOnAccount: { allocatedAmount: Prisma.Decimal | null }[]) {
  const { currentAmount, needsAllocation, overAllocated } = allocate(goal, goalsOnAccount);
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
    allocatedAmount: goal.allocatedAmount === null ? null : Number(goal.allocatedAmount),
    needsAllocation,
    overAllocated,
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
  const goalsByAccount = new Map<string, SavingsGoalWithAccount[]>();
  for (const goal of goals) goalsByAccount.set(goal.accountId, [...(goalsByAccount.get(goal.accountId) ?? []), goal]);
  return goals.map((goal) => withProgress(goal, goalsByAccount.get(goal.accountId)!));
}

// One goal's progress needs the other goals on its account too.
async function withProgressOnAccount(userId: string, goal: SavingsGoalWithAccount) {
  const goalsOnAccount = await prisma.savingsGoal.findMany({
    where: { userId, accountId: goal.accountId },
    select: { allocatedAmount: true },
  });
  return withProgress(goal, goalsOnAccount);
}

export async function getSavingsGoal(userId: string, id: string) {
  const goal = await prisma.savingsGoal.findFirst({ where: { id, userId }, include: { account: true } });
  if (!goal) throw new ApiError(404, "Savings goal not found");
  return withProgressOnAccount(userId, goal);
}

export async function createSavingsGoal(
  userId: string,
  data: { accountId: string; name: string; targetAmount: number; targetDate?: string; allocatedAmount?: number }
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
      allocatedAmount: data.allocatedAmount,
    },
    include: { account: true },
  });
  return withProgressOnAccount(userId, goal);
}

export async function updateSavingsGoal(
  userId: string,
  id: string,
  data: { accountId?: string; name?: string; targetAmount?: number; targetDate?: string | null; allocatedAmount?: number | null }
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
      // null clears it: the goal goes back to taking what is left on the account.
      allocatedAmount: data.allocatedAmount,
    },
    include: { account: true },
  });
  return withProgressOnAccount(userId, goal);
}

export async function deleteSavingsGoal(userId: string, id: string) {
  const existing = await prisma.savingsGoal.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Savings goal not found");
  await prisma.savingsGoal.delete({ where: { id } });
}
