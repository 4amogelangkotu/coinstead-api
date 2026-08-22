import { Request, Response } from "express";
import * as shoppingListsService from "./shopping-lists.service";

export async function listShoppingListsHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.listShoppingLists(req.user!.sub));
}

export async function getShoppingListHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.getShoppingList(req.user!.sub, req.params.id));
}

export async function createShoppingListHandler(req: Request, res: Response) {
  res.status(201).json(await shoppingListsService.createShoppingList(req.user!.sub, req.body));
}

export async function updateShoppingListHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.updateShoppingList(req.user!.sub, req.params.id, req.body));
}

export async function deleteShoppingListHandler(req: Request, res: Response) {
  await shoppingListsService.deleteShoppingList(req.user!.sub, req.params.id);
  res.status(204).send();
}

export async function addItemHandler(req: Request, res: Response) {
  res.status(201).json(await shoppingListsService.addItem(req.user!.sub, req.params.id, req.body));
}

export async function updateItemHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.updateItem(req.user!.sub, req.params.id, req.params.itemId, req.body));
}

export async function deleteItemHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.deleteItem(req.user!.sub, req.params.id, req.params.itemId));
}

export async function clearCheckedItemsHandler(req: Request, res: Response) {
  res.json(await shoppingListsService.clearCheckedItems(req.user!.sub, req.params.id));
}
