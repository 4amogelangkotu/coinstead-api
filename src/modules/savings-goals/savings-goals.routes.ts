import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createSavingsGoalSchema, idParamSchema, updateSavingsGoalSchema } from "./savings-goals.schema";
import {
  createSavingsGoalHandler,
  deleteSavingsGoalHandler,
  getSavingsGoalHandler,
  listSavingsGoalsHandler,
  updateSavingsGoalHandler,
} from "./savings-goals.controller";

export const savingsGoalsRouter = Router();

savingsGoalsRouter.get("/", asyncHandler(listSavingsGoalsHandler));
savingsGoalsRouter.get("/:id", validate(idParamSchema), asyncHandler(getSavingsGoalHandler));
savingsGoalsRouter.post("/", validate(createSavingsGoalSchema), asyncHandler(createSavingsGoalHandler));
savingsGoalsRouter.patch("/:id", validate(updateSavingsGoalSchema), asyncHandler(updateSavingsGoalHandler));
savingsGoalsRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteSavingsGoalHandler));
