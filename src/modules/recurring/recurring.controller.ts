import { Request, Response } from "express";
import * as recurringService from "./recurring.service";

export async function listRecurringHandler(req: Request, res: Response) {
  res.json(await recurringService.listRecurring(req.user!.sub));
}

export async function getRecurringHandler(req: Request, res: Response) {
  res.json(await recurringService.getRecurring(req.user!.sub, req.params.id));
}

export async function createRecurringHandler(req: Request, res: Response) {
  res.status(201).json(await recurringService.createRecurring(req.user!.sub, req.body));
}

export async function updateRecurringHandler(req: Request, res: Response) {
  res.json(await recurringService.updateRecurring(req.user!.sub, req.params.id, req.body));
}

export async function deleteRecurringHandler(req: Request, res: Response) {
  await recurringService.deleteRecurring(req.user!.sub, req.params.id);
  res.status(204).send();
}

export async function runRecurringHandler(req: Request, res: Response) {
  const { transactions, skipped } = await recurringService.runDueRecurringTransactions({ userId: req.user!.sub });
  res.json({ created: transactions.length, transactions, skipped });
}
