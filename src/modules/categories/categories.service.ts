import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

export function listCategories(userId: string) {
  return prisma.category.findMany({ where: { userId }, orderBy: { name: "asc" } });
}

export async function getCategory(userId: string, id: string) {
  const category = await prisma.category.findFirst({ where: { id, userId } });
  if (!category) throw new ApiError(404, "Category not found");
  return category;
}

export async function createCategory(userId: string, data: { name: string; type: string }) {
  const existing = await prisma.category.findFirst({ where: { userId, name: data.name } });
  if (existing) throw new ApiError(409, "A category with this name already exists");

  return prisma.category.create({
    data: { userId, name: data.name, type: data.type as never },
  });
}

export async function updateCategory(userId: string, id: string, data: { name?: string; type?: string }) {
  await getCategory(userId, id);
  return prisma.category.update({
    where: { id },
    data: { name: data.name, type: data.type as never },
  });
}

export async function deleteCategory(userId: string, id: string) {
  await getCategory(userId, id);
  await prisma.category.delete({ where: { id } });
}
