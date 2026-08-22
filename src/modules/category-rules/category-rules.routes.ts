import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createCategoryRuleSchema, idParamSchema, updateCategoryRuleSchema } from "./category-rules.schema";
import {
  createCategoryRuleHandler,
  deleteCategoryRuleHandler,
  generateRulesFromHistoryHandler,
  listCategoryRulesHandler,
  updateCategoryRuleHandler,
} from "./category-rules.controller";

export const categoryRulesRouter = Router();

categoryRulesRouter.get("/", asyncHandler(listCategoryRulesHandler));
categoryRulesRouter.post("/generate-from-history", asyncHandler(generateRulesFromHistoryHandler));
categoryRulesRouter.post("/", validate(createCategoryRuleSchema), asyncHandler(createCategoryRuleHandler));
categoryRulesRouter.patch("/:id", validate(updateCategoryRuleSchema), asyncHandler(updateCategoryRuleHandler));
categoryRulesRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteCategoryRuleHandler));
