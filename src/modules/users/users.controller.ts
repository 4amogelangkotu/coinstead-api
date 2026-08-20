import { Request, Response } from "express";
import { prisma } from "../../config/db";
import { ApiError } from "../../utils/ApiError";

export async function meHandler(req: Request, res: Response) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.sub } });
  if (!user) throw new ApiError(404, "User not found");
  res.json({ id: user.id, email: user.email, name: user.name, createdAt: user.createdAt });
}
