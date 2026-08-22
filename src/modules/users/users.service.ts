import bcrypt from "bcrypt";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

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

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) throw new ApiError(401, "Current password is incorrect");

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
}

export async function exportUserData(userId: string) {
  const [user, accounts, categories, transactions, budgets, recurringTransactions] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.account.findMany({ where: { userId } }),
    prisma.category.findMany({ where: { userId } }),
    prisma.transaction.findMany({ where: { userId }, orderBy: { date: "desc" } }),
    prisma.budget.findMany({ where: { userId } }),
    prisma.recurringTransaction.findMany({ where: { userId } }),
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
    budgets,
    recurringTransactions,
  };
}
