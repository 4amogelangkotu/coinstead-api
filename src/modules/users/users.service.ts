import bcrypt from "bcrypt";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { signToken } from "../auth/auth.service";

const SALT_ROUNDS = 12;

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError(404, "User not found");
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    currency: user.currency,
    budgetCycleStartDay: user.budgetCycleStartDay,
    createdAt: user.createdAt,
  };
}

export async function updateMe(
  userId: string,
  data: { name?: string; currency?: string; budgetCycleStartDay?: number }
) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { name: data.name, currency: data.currency, budgetCycleStartDay: data.budgetCycleStartDay },
  });
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    currency: user.currency,
    budgetCycleStartDay: user.budgetCycleStartDay,
    createdAt: user.createdAt,
  };
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError(404, "User not found");

  // 400, not 401: the request itself is signed in; one field is wrong. The web
  // app treats a 401 on a signed-in request as "this session was signed out".
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) throw new ApiError(400, "Current password is incorrect");

  // A new password signs out every existing session; the caller gets a fresh
  // token so the tab that changed it stays signed in.
  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });
  return { token: signToken(updated) };
}

/** Signs out every session of this user, the calling one included. */
export async function signOutEverywhere(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
}

/**
 * Everything the user owns, as stored. test/integration/export.test.ts fails
 * when a model with a userId is added to the schema but not to this export.
 * Child rows ride inside their parent: a budget's categoryIds, a shopping
 * list's items. The password hash is never included.
 */
export async function exportUserData(userId: string) {
  const [user, accounts, categories, transactions, budgets, savingsGoals, categoryRules, recurringTransactions, shoppingLists] =
    await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.account.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      prisma.category.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      prisma.transaction.findMany({ where: { userId }, orderBy: { date: "desc" } }),
      prisma.budget.findMany({
        where: { userId },
        include: { categories: { select: { categoryId: true } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.savingsGoal.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      prisma.categoryRule.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      prisma.recurringTransaction.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
      prisma.shoppingList.findMany({
        where: { userId },
        include: { items: { orderBy: { createdAt: "asc" } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);

  if (!user) throw new ApiError(404, "User not found");

  return {
    exportedAt: new Date().toISOString(),
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      currency: user.currency,
      budgetCycleStartDay: user.budgetCycleStartDay,
      createdAt: user.createdAt,
    },
    accounts,
    categories,
    transactions,
    budgets: budgets.map(({ categories: budgetCategories, ...budget }) => ({
      ...budget,
      categoryIds: budgetCategories.map((bc) => bc.categoryId),
    })),
    savingsGoals,
    categoryRules,
    recurringTransactions,
    shoppingLists,
  };
}
