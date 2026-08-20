import { Request, Response } from "express";
import * as reportsService from "./reports.service";

export async function spendByCategoryHandler(req: Request, res: Response) {
  res.json(await reportsService.spendByCategory(req.user!.sub, req.query as never));
}

export async function monthlySummaryHandler(req: Request, res: Response) {
  res.json(await reportsService.monthlySummary(req.user!.sub, req.query as never));
}

export async function netWorthHandler(req: Request, res: Response) {
  res.json({ netWorth: await reportsService.netWorth(req.user!.sub) });
}
