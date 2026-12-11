import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { User } from "@prisma/client";
import { prisma } from "../../config/db";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";

const SALT_ROUNDS = 12;

// Auth responses cache this in the client's session storage rather than
// re-fetching /users/me on load, so it needs every profile field the app
// reads elsewhere (currency, budgetCycleStartDay) — not just id/email/name.
function serializeUser(user: User) {
  return { id: user.id, email: user.email, name: user.name, currency: user.currency, budgetCycleStartDay: user.budgetCycleStartDay };
}

// `ver` is the user's tokenVersion when the token was issued; requireAuth
// refuses the token once that version has moved on (see middleware/auth.ts).
export function signToken(user: Pick<User, "id" | "email" | "tokenVersion">) {
  const options: jwt.SignOptions = { expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"] };
  return jwt.sign({ sub: user.id, email: user.email, ver: user.tokenVersion }, env.jwtSecret, options);
}

// Email uniqueness needs to be case-insensitive (mail providers are, users expect it,
// and mobile keyboards auto-capitalize) — normalize before every lookup/write so
// "Name@x.com" and "name@x.com" always resolve to the same account.
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function register(email: string, password: string, name: string) {
  const normalizedEmail = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ApiError(409, "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await prisma.user.create({
    data: { email: normalizedEmail, passwordHash, name },
  });

  const token = signToken(user);
  return { token, user: serializeUser(user) };
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
  if (!user) {
    throw new ApiError(401, "Invalid email or password");
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new ApiError(401, "Invalid email or password");
  }

  const token = signToken(user);
  return { token, user: serializeUser(user) };
}
