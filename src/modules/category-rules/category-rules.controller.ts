import { Request, Response } from "express";
import * as categoryRulesService from "./category-rules.service";

export async function listCategoryRulesHandler(req: Request, res: Response) {
  res.json(await categoryRulesService.listCategoryRules(req.user!.sub));
}

export async function createCategoryRuleHandler(req: Request, res: Response) {
  res.status(201).json(await categoryRulesService.createCategoryRule(req.user!.sub, req.body));
}

export async function updateCategoryRuleHandler(req: Request, res: Response) {
  res.json(await categoryRulesService.updateCategoryRule(req.user!.sub, req.params.id, req.body));
}

export async function deleteCategoryRuleHandler(req: Request, res: Response) {
  await categoryRulesService.deleteCategoryRule(req.user!.sub, req.params.id);
  res.status(204).send();
}

export async function generateRulesFromHistoryHandler(req: Request, res: Response) {
  res.json(await categoryRulesService.generateRulesFromHistory(req.user!.sub));
}
