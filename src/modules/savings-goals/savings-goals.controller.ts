import { Request, Response } from "express";
import * as savingsGoalsService from "./savings-goals.service";

export async function listSavingsGoalsHandler(req: Request, res: Response) {
  res.json(await savingsGoalsService.listSavingsGoals(req.user!.sub));
}

export async function getSavingsGoalHandler(req: Request, res: Response) {
  res.json(await savingsGoalsService.getSavingsGoal(req.user!.sub, req.params.id));
}

export async function createSavingsGoalHandler(req: Request, res: Response) {
  res.status(201).json(await savingsGoalsService.createSavingsGoal(req.user!.sub, req.body));
}

export async function updateSavingsGoalHandler(req: Request, res: Response) {
  res.json(await savingsGoalsService.updateSavingsGoal(req.user!.sub, req.params.id, req.body));
}

export async function deleteSavingsGoalHandler(req: Request, res: Response) {
  await savingsGoalsService.deleteSavingsGoal(req.user!.sub, req.params.id);
  res.status(204).send();
}
