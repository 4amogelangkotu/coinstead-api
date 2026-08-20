import { Router } from "express";
import multer from "multer";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { ApiError } from "../../utils/ApiError";
import { commitStatementImportSchema, parseStatementSchema } from "./statement-imports.schema";
import {
  commitStatementImportHandler,
  getCapabilitiesHandler,
  parseStatementHandler,
} from "./statement-imports.controller";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      cb(new ApiError(400, "Only PDF files are supported"));
      return;
    }
    cb(null, true);
  },
});

export const statementImportsRouter = Router();

statementImportsRouter.get("/capabilities", asyncHandler(getCapabilitiesHandler));

statementImportsRouter.post(
  "/parse",
  upload.single("file"),
  validate(parseStatementSchema),
  asyncHandler(parseStatementHandler)
);

statementImportsRouter.post(
  "/commit",
  validate(commitStatementImportSchema),
  asyncHandler(commitStatementImportHandler)
);
