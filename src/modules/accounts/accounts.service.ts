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
  const existing = await getAccount(userId, id);

  // An asset balance is money held; a liability balance is money owed (see
  // utils/accountLiability.ts). Moving between the two flips the sign, so the
  // account's contribution to net worth stays the same: R500 in a cheque account
  // becomes R500 in credit (-500 owed) on a card, and back again.
  const flipsSide =
    data.type !== undefined && isLiabilityAccountType(data.type) !== isLiabilityAccountType(existing.type);
  // Credit fields only mean something on a liability account.
  const becomesAsset = data.type !== undefined && !isLiabilityAccountType(data.type);

  // Conditional on the type read above, so a concurrent type change cannot be
  // flipped twice. The balance is negated in the same statement, so a
  // concurrent transaction's increment is never lost.
  const updated = await prisma.account.updateMany({
    where: { id, userId, type: existing.type },
    data: {
      name: data.name,
      type: data.type as never,
      balance: flipsSide ? { multiply: -1 } : undefined,
      creditLimit: becomesAsset ? null : data.creditLimit,
      minimumPayment: becomesAsset ? null : data.minimumPayment,
      paymentDueDay: becomesAsset ? null : data.paymentDueDay,
      interestRate: becomesAsset ? null : data.interestRate,
    },
  });
  if (updated.count === 0) throw new ApiError(409, "The account changed while it was being updated; try again");

  return getAccount(userId, id);
}

export async function deleteAccount(userId: string, id: string) {
  await getAccount(userId, id);
  await prisma.account.delete({ where: { id } });
}
