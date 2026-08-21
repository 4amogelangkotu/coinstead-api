import { Router } from "express";
import path from "node:path";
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

const ALLOWED_EXTENSIONS = [".pdf", ".csv"];

// Vercel serverless functions hard-cap the total request body at 4.5MB, so this
// stays under that with headroom for multipart overhead and the other fields.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    // Browsers report CSV under inconsistent mimetypes (text/csv, application/vnd.ms-excel,
    // text/plain, ...), so the extension is the reliable signal here.
    if (!ALLOWED_EXTENSIONS.includes(path.extname(file.originalname).toLowerCase())) {
      cb(new ApiError(400, "Only PDF and CSV files are supported"));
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
