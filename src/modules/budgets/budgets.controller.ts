import { Request, Response } from "express";
import * as budgetsService from "./budgets.service";

export async function listBudgetsHandler(req: Request, res: Response) {
  res.json(await budgetsService.listBudgetsWithProgress(req.user!.sub));
}

export async function getBudgetHandler(req: Request, res: Response) {
  res.json(await budgetsService.getBudget(req.user!.sub, req.params.id));
}

export async function createBudgetHandler(req: Request, res: Response) {
  res.status(201).json(await budgetsService.createBudget(req.user!.sub, req.body));
}

export async function updateBudgetHandler(req: Request, res: Response) {
  res.json(await budgetsService.updateBudget(req.user!.sub, req.params.id, req.body));
}

export async function deleteBudgetHandler(req: Request, res: Response) {
  await budgetsService.deleteBudget(req.user!.sub, req.params.id);
  res.status(204).send();
}
