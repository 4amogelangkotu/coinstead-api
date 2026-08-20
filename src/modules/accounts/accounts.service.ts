import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

export function listAccounts(userId: string) {
  return prisma.account.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
}

export async function getAccount(userId: string, id: string) {
  const account = await prisma.account.findFirst({ where: { id, userId } });
  if (!account) throw new ApiError(404, "Account not found");
  return account;
}

export function createAccount(userId: string, data: { name: string; type: string; balance?: number }) {
  return prisma.account.create({
    data: {
      userId,
      name: data.name,
      type: data.type as never,
      balance: data.balance ?? 0,
    },
  });
}

export async function updateAccount(userId: string, id: string, data: { name?: string; type?: string }) {
  await getAccount(userId, id);
  return prisma.account.update({
    where: { id },
    data: { name: data.name, type: data.type as never },
  });
}

export async function deleteAccount(userId: string, id: string) {
  await getAccount(userId, id);
  await prisma.account.delete({ where: { id } });
}
