import { Request, Response } from "express";
import { ApiError } from "../../utils/ApiError";
import * as statementImportsService from "./statement-imports.service";

export async function parseStatementHandler(req: Request, res: Response) {
  if (!req.file) {
    throw new ApiError(400, "PDF file is required (multipart field name: file)");
  }

  const result = await statementImportsService.parseStatement(req.user!.sub, req.body.accountId, req.file.buffer);
  res.json(result);
}

export async function commitStatementImportHandler(req: Request, res: Response) {
  const { accountId, transactions } = req.body;
  const result = await statementImportsService.commitStatementImport(req.user!.sub, accountId, transactions);
  res.status(201).json(result);
}
