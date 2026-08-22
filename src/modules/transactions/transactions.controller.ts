import { Request, Response } from "express";
import * as transactionsService from "./transactions.service";

export async function listTransactionsHandler(req: Request, res: Response) {
  const result = await transactionsService.listTransactions(req.user!.sub, req.query as never);
  res.json(result);
}

export async function getTransactionHandler(req: Request, res: Response) {
  res.json(await transactionsService.getTransaction(req.user!.sub, req.params.id));
}

export async function createTransactionHandler(req: Request, res: Response) {
  res.status(201).json(await transactionsService.createTransaction(req.user!.sub, req.body));
}

export async function createTransferHandler(req: Request, res: Response) {
  res.status(201).json(await transactionsService.createTransfer(req.user!.sub, req.body));
}

export async function updateTransactionHandler(req: Request, res: Response) {
  res.json(await transactionsService.updateTransaction(req.user!.sub, req.params.id, req.body));
}

export async function deleteTransactionHandler(req: Request, res: Response) {
  await transactionsService.deleteTransaction(req.user!.sub, req.params.id);
  res.status(204).send();
}
