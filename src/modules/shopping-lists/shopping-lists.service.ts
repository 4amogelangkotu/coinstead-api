import { Prisma } from "@prisma/client";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

type ListWithItems = Prisma.ShoppingListGetPayload<{ include: { items: true } }>;

function serializeItem(item: ListWithItems["items"][number]) {
  return {
    id: item.id,
    name: item.name,
    estimatedPrice: item.estimatedPrice === null ? null : Number(item.estimatedPrice),
    checked: item.checked,
    createdAt: item.createdAt,
  };
}

function serializeList(list: ListWithItems) {
  const items = [...list.items].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const estimatedTotal = items.reduce((sum, item) => sum + (item.estimatedPrice ? Number(item.estimatedPrice) : 0), 0);
  const checkedCount = items.filter((item) => item.checked).length;

  return {
    id: list.id,
    name: list.name,
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
    items: items.map(serializeItem),
    itemCount: items.length,
    checkedCount,
    estimatedTotal,
  };
}

async function findList(userId: string, id: string) {
  const list = await prisma.shoppingList.findFirst({ where: { id, userId }, include: { items: true } });
  if (!list) throw new ApiError(404, "Shopping list not found");
  return list;
}

export async function listShoppingLists(userId: string) {
  const lists = await prisma.shoppingList.findMany({
    where: { userId },
    include: { items: true },
    orderBy: { createdAt: "asc" },
  });
  return lists.map(serializeList);
}

export async function getShoppingList(userId: string, id: string) {
  return serializeList(await findList(userId, id));
}

export async function createShoppingList(userId: string, data: { name: string }) {
  const list = await prisma.shoppingList.create({
    data: { userId, name: data.name },
    include: { items: true },
  });
  return serializeList(list);
}

export async function updateShoppingList(userId: string, id: string, data: { name: string }) {
  await findList(userId, id);
  const list = await prisma.shoppingList.update({
    where: { id },
    data: { name: data.name },
    include: { items: true },
  });
  return serializeList(list);
}

export async function deleteShoppingList(userId: string, id: string) {
  await findList(userId, id);
  await prisma.shoppingList.delete({ where: { id } });
}

export async function addItem(userId: string, listId: string, data: { name: string; estimatedPrice?: number }) {
  await findList(userId, listId);
  await prisma.shoppingListItem.create({
    data: { listId, name: data.name, estimatedPrice: data.estimatedPrice },
  });
  return getShoppingList(userId, listId);
}

export async function updateItem(
  userId: string,
  listId: string,
  itemId: string,
  data: { name?: string; estimatedPrice?: number | null; checked?: boolean }
) {
  const list = await findList(userId, listId);
  const item = list.items.find((i) => i.id === itemId);
  if (!item) throw new ApiError(404, "Item not found");

  await prisma.shoppingListItem.update({
    where: { id: itemId },
    data: { name: data.name, estimatedPrice: data.estimatedPrice, checked: data.checked },
  });
  return getShoppingList(userId, listId);
}

export async function deleteItem(userId: string, listId: string, itemId: string) {
  const list = await findList(userId, listId);
  const item = list.items.find((i) => i.id === itemId);
  if (!item) throw new ApiError(404, "Item not found");

  await prisma.shoppingListItem.delete({ where: { id: itemId } });
  return getShoppingList(userId, listId);
}

export async function clearCheckedItems(userId: string, listId: string) {
  await findList(userId, listId);
  await prisma.shoppingListItem.deleteMany({ where: { listId, checked: true } });
  return getShoppingList(userId, listId);
}
