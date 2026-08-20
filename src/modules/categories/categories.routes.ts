import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createCategorySchema, idParamSchema, updateCategorySchema } from "./categories.schema";
import {
  createCategoryHandler,
  deleteCategoryHandler,
  getCategoryHandler,
  listCategoriesHandler,
  updateCategoryHandler,
} from "./categories.controller";

export const categoriesRouter = Router();

categoriesRouter.get("/", asyncHandler(listCategoriesHandler));
categoriesRouter.get("/:id", validate(idParamSchema), asyncHandler(getCategoryHandler));
categoriesRouter.post("/", validate(createCategorySchema), asyncHandler(createCategoryHandler));
categoriesRouter.patch("/:id", validate(updateCategorySchema), asyncHandler(updateCategoryHandler));
categoriesRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteCategoryHandler));
