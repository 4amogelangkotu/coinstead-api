import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../config/db";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

export interface AuthPayload {
  sub: string;
  email: string;
  // The user's tokenVersion when the token was issued. Tokens issued before
  // versions existed have none and count as version 0.
  ver?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

/**
 * Checks the bearer token's signature and expiry, then that the token has not
 * been signed out: its version must still match the user's tokenVersion, which
 * a password change or "log out everywhere" raises. That costs one small
 * database read per request, and also refuses tokens of deleted users.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return next(new ApiError(401, "Missing or invalid Authorization header"));
  }

  let payload: AuthPayload;
  try {
    payload = jwt.verify(header.slice("Bearer ".length), env.jwtSecret) as AuthPayload;
  } catch {
    return next(new ApiError(401, "Invalid or expired token"));
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { tokenVersion: true } });
    if (!user || user.tokenVersion !== (payload.ver ?? 0)) {
      return next(new ApiError(401, "This session has been signed out"));
    }
  } catch (error) {
    return next(error);
  }

  req.user = payload;
  next();
}
