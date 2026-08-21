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
  await usersService.changePassword(req.user!.sub, currentPassword, newPassword);
  res.status(204).send();
}

export async function exportDataHandler(req: Request, res: Response) {
  const data = await usersService.exportUserData(req.user!.sub);
  res.setHeader("Content-Disposition", `attachment; filename="budgeting-export-${Date.now()}.json"`);
  res.json(data);
}
