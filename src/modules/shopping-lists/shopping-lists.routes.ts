import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import {
  createItemSchema,
  createShoppingListSchema,
  itemIdParamSchema,
  listIdParamSchema,
  updateItemSchema,
  updateShoppingListSchema,
} from "./shopping-lists.schema";
import {
  addItemHandler,
  clearCheckedItemsHandler,
  createShoppingListHandler,
  deleteItemHandler,
  deleteShoppingListHandler,
  getShoppingListHandler,
  listShoppingListsHandler,
  updateItemHandler,
  updateShoppingListHandler,
} from "./shopping-lists.controller";

export const shoppingListsRouter = Router();

shoppingListsRouter.get("/", asyncHandler(listShoppingListsHandler));
shoppingListsRouter.get("/:id", validate(listIdParamSchema), asyncHandler(getShoppingListHandler));
shoppingListsRouter.post("/", validate(createShoppingListSchema), asyncHandler(createShoppingListHandler));
shoppingListsRouter.patch("/:id", validate(updateShoppingListSchema), asyncHandler(updateShoppingListHandler));
shoppingListsRouter.delete("/:id", validate(listIdParamSchema), asyncHandler(deleteShoppingListHandler));

shoppingListsRouter.post("/:id/items", validate(createItemSchema), asyncHandler(addItemHandler));
shoppingListsRouter.patch("/:id/items/:itemId", validate(updateItemSchema), asyncHandler(updateItemHandler));
shoppingListsRouter.delete("/:id/items/:itemId", validate(itemIdParamSchema), asyncHandler(deleteItemHandler));
shoppingListsRouter.post("/:id/items/clear-checked", validate(listIdParamSchema), asyncHandler(clearCheckedItemsHandler));
