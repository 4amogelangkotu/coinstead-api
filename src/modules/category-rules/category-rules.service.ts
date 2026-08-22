import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

function serialize(rule: { id: string; keyword: string; categoryId: string; createdAt: Date; category: { name: string } }) {
  return { id: rule.id, keyword: rule.keyword, categoryId: rule.categoryId, categoryName: rule.category.name, createdAt: rule.createdAt };
}

export async function listCategoryRules(userId: string) {
  const rules = await prisma.categoryRule.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { createdAt: "asc" },
  });
  return rules.map(serialize);
}

export async function createCategoryRule(userId: string, data: { keyword: string; categoryId: string }) {
  const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
  if (!category) throw new ApiError(404, "Category not found");

  const existing = await prisma.categoryRule.findFirst({
    where: { userId, keyword: { equals: data.keyword, mode: "insensitive" } },
  });
  if (existing) throw new ApiError(409, "A rule for this keyword already exists");

  const rule = await prisma.categoryRule.create({
    data: { userId, keyword: data.keyword, categoryId: data.categoryId },
    include: { category: true },
  });
  return serialize(rule);
}

export async function updateCategoryRule(userId: string, id: string, data: { keyword?: string; categoryId?: string }) {
  const existing = await prisma.categoryRule.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Rule not found");

  if (data.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: data.categoryId, userId } });
    if (!category) throw new ApiError(404, "Category not found");
  }

  if (data.keyword) {
    const duplicate = await prisma.categoryRule.findFirst({
      where: { userId, keyword: { equals: data.keyword, mode: "insensitive" }, id: { not: id } },
    });
    if (duplicate) throw new ApiError(409, "A rule for this keyword already exists");
  }

  const rule = await prisma.categoryRule.update({
    where: { id },
    data: { keyword: data.keyword, categoryId: data.categoryId },
    include: { category: true },
  });
  return serialize(rule);
}

export async function deleteCategoryRule(userId: string, id: string) {
  const existing = await prisma.categoryRule.findFirst({ where: { id, userId } });
  if (!existing) throw new ApiError(404, "Rule not found");
  await prisma.categoryRule.delete({ where: { id } });
}
