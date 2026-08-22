import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";
import { isLiabilityAccountType } from "../../utils/accountLiability";

export function listAccounts(userId: string) {
  return prisma.account.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
}

export async function getAccount(userId: string, id: string) {
  const account = await prisma.account.findFirst({ where: { id, userId } });
  if (!account) throw new ApiError(404, "Account not found");
  return account;
}

interface LiabilityFields {
  creditLimit?: number;
  minimumPayment?: number;
  paymentDueDay?: number;
  interestRate?: number;
}

export function createAccount(userId: string, data: { name: string; type: string; balance?: number } & LiabilityFields) {
  return prisma.account.create({
    data: {
      userId,
      name: data.name,
      type: data.type as never,
      balance: data.balance ?? 0,
      creditLimit: isLiabilityAccountType(data.type) ? data.creditLimit : undefined,
      minimumPayment: isLiabilityAccountType(data.type) ? data.minimumPayment : undefined,
      paymentDueDay: isLiabilityAccountType(data.type) ? data.paymentDueDay : undefined,
      interestRate: isLiabilityAccountType(data.type) ? data.interestRate : undefined,
    },
  });
}

export async function updateAccount(
  userId: string,
  id: string,
  data: {
    name?: string;
    type?: string;
    creditLimit?: number | null;
    minimumPayment?: number | null;
    paymentDueDay?: number | null;
    interestRate?: number | null;
  }
) {
  await getAccount(userId, id);
  return prisma.account.update({
    where: { id },
    data: {
      name: data.name,
      type: data.type as never,
      creditLimit: data.creditLimit,
      minimumPayment: data.minimumPayment,
      paymentDueDay: data.paymentDueDay,
      interestRate: data.interestRate,
    },
  });
}

export async function deleteAccount(userId: string, id: string) {
  await getAccount(userId, id);
  await prisma.account.delete({ where: { id } });
}
