import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createBudgetSchema, idParamSchema, updateBudgetSchema } from "./budgets.schema";
import {
  createBudgetHandler,
  deleteBudgetHandler,
  getBudgetHandler,
  listBudgetsHandler,
  updateBudgetHandler,
} from "./budgets.controller";

export const budgetsRouter = Router();

budgetsRouter.get("/", asyncHandler(listBudgetsHandler));
budgetsRouter.get("/:id", validate(idParamSchema), asyncHandler(getBudgetHandler));
budgetsRouter.post("/", validate(createBudgetSchema), asyncHandler(createBudgetHandler));
budgetsRouter.patch("/:id", validate(updateBudgetSchema), asyncHandler(updateBudgetHandler));
budgetsRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteBudgetHandler));
