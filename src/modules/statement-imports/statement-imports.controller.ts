import { Request, Response } from "express";
import { ApiError } from "../../utils/ApiError";
import * as statementImportsService from "./statement-imports.service";

export async function getCapabilitiesHandler(_req: Request, res: Response) {
  res.json({ aiAvailable: statementImportsService.isClaudeAvailable() });
}

export async function parseStatementHandler(req: Request, res: Response) {
  if (!req.file) {
    throw new ApiError(400, "A PDF or CSV file is required (multipart field name: file)");
  }

  const { accountId, method, timeZone } = req.body;
  const result = await statementImportsService.parseStatement(
    req.user!.sub,
    accountId,
    req.file.buffer,
    req.file.originalname,
    method,
    timeZone
  );
  res.json(result);
}

export async function commitStatementImportHandler(req: Request, res: Response) {
  const { accountId, transactions } = req.body;
  const result = await statementImportsService.commitStatementImport(req.user!.sub, accountId, transactions);
  res.status(201).json(result);
}
