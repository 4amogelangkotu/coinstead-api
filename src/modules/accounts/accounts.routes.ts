import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { createAccountSchema, idParamSchema, updateAccountSchema } from "./accounts.schema";
import {
  createAccountHandler,
  deleteAccountHandler,
  getAccountHandler,
  listAccountsHandler,
  updateAccountHandler,
} from "./accounts.controller";

export const accountsRouter = Router();

accountsRouter.get("/", asyncHandler(listAccountsHandler));
accountsRouter.get("/:id", validate(idParamSchema), asyncHandler(getAccountHandler));
accountsRouter.post("/", validate(createAccountSchema), asyncHandler(createAccountHandler));
accountsRouter.patch("/:id", validate(updateAccountSchema), asyncHandler(updateAccountHandler));
accountsRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteAccountHandler));
