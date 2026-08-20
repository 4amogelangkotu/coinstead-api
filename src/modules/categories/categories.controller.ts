import { Request, Response } from "express";
import * as categoriesService from "./categories.service";

export async function listCategoriesHandler(req: Request, res: Response) {
  res.json(await categoriesService.listCategories(req.user!.sub));
}

export async function getCategoryHandler(req: Request, res: Response) {
  res.json(await categoriesService.getCategory(req.user!.sub, req.params.id));
}

export async function createCategoryHandler(req: Request, res: Response) {
  res.status(201).json(await categoriesService.createCategory(req.user!.sub, req.body));
}

export async function updateCategoryHandler(req: Request, res: Response) {
  res.json(await categoriesService.updateCategory(req.user!.sub, req.params.id, req.body));
}

export async function deleteCategoryHandler(req: Request, res: Response) {
  await categoriesService.deleteCategory(req.user!.sub, req.params.id);
  res.status(204).send();
}
