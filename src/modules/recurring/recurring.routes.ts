import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createRecurringSchema, idParamSchema, updateRecurringSchema } from "./recurring.schema";
import {
  createRecurringHandler,
  deleteRecurringHandler,
  getRecurringHandler,
  listRecurringHandler,
  runRecurringHandler,
  updateRecurringHandler,
} from "./recurring.controller";

export const recurringRouter = Router();

recurringRouter.get("/", asyncHandler(listRecurringHandler));
recurringRouter.post("/run", asyncHandler(runRecurringHandler));
recurringRouter.get("/:id", validate(idParamSchema), asyncHandler(getRecurringHandler));
recurringRouter.post("/", validate(createRecurringSchema), asyncHandler(createRecurringHandler));
recurringRouter.patch("/:id", validate(updateRecurringSchema), asyncHandler(updateRecurringHandler));
recurringRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteRecurringHandler));
