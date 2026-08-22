import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import {
  createTransactionSchema,
  createTransferSchema,
  idParamSchema,
  listTransactionsSchema,
  updateTransactionSchema,
} from "./transactions.schema";
import {
  createTransactionHandler,
  createTransferHandler,
  deleteTransactionHandler,
  getTransactionHandler,
  listTransactionsHandler,
  updateTransactionHandler,
} from "./transactions.controller";

export const transactionsRouter = Router();

transactionsRouter.get("/", validate(listTransactionsSchema), asyncHandler(listTransactionsHandler));
transactionsRouter.get("/:id", validate(idParamSchema), asyncHandler(getTransactionHandler));
transactionsRouter.post("/transfer", validate(createTransferSchema), asyncHandler(createTransferHandler));
transactionsRouter.post("/", validate(createTransactionSchema), asyncHandler(createTransactionHandler));
transactionsRouter.patch("/:id", validate(updateTransactionSchema), asyncHandler(updateTransactionHandler));
transactionsRouter.delete("/:id", validate(idParamSchema), asyncHandler(deleteTransactionHandler));
