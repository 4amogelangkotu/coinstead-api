import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { rangeQuerySchema } from "./reports.schema";
import { monthlySummaryHandler, netWorthHandler, spendByCategoryHandler } from "./reports.controller";

export const reportsRouter = Router();

reportsRouter.get("/spend-by-category", validate(rangeQuerySchema), asyncHandler(spendByCategoryHandler));
reportsRouter.get("/monthly-summary", validate(rangeQuerySchema), asyncHandler(monthlySummaryHandler));
reportsRouter.get("/net-worth", asyncHandler(netWorthHandler));
