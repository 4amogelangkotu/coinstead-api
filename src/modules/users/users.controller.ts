import { Request, Response } from "express";
import * as usersService from "./users.service";

export async function meHandler(req: Request, res: Response) {
  res.json(await usersService.getMe(req.user!.sub));
}

export async function updateMeHandler(req: Request, res: Response) {
  res.json(await usersService.updateMe(req.user!.sub, req.body));
}

export async function changePasswordHandler(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body;
  res.json(await usersService.changePassword(req.user!.sub, currentPassword, newPassword));
}

export async function signOutEverywhereHandler(req: Request, res: Response) {
  await usersService.signOutEverywhere(req.user!.sub);
  res.status(204).send();
}

export async function exportDataHandler(req: Request, res: Response) {
  const data = await usersService.exportUserData(req.user!.sub);
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Disposition", `attachment; filename="coinstead-export-${day}.json"`);
  res.json(data);
}
