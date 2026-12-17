import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { bodyEmail, clientIp, rateLimit, type RateLimitRule } from "../../middleware/rateLimit";
import { loginSchema, registerSchema } from "./auth.schema";
import { loginHandler, registerHandler } from "./auth.controller";

const FIFTEEN_MINUTES = 15 * 60;
const ONE_HOUR = 60 * 60;

// Slows down password guessing. Per IP, generous enough for a household
// behind one router; per email, so guesses spread across many IPs still stop
// at 10 for one account. Counts include successful logins.
export const authRateLimits = {
  loginByIp: { name: "login-ip", limit: 30, windowSeconds: FIFTEEN_MINUTES, key: clientIp },
  loginByEmail: { name: "login-email", limit: 10, windowSeconds: FIFTEEN_MINUTES, key: bodyEmail },
  registerByIp: { name: "register-ip", limit: 10, windowSeconds: ONE_HOUR, key: clientIp },
} satisfies Record<string, RateLimitRule>;

export const authRouter = Router();

authRouter.post(
  "/register",
  validate(registerSchema),
  rateLimit(authRateLimits.registerByIp),
  asyncHandler(registerHandler)
);
authRouter.post(
  "/login",
  validate(loginSchema),
  rateLimit(authRateLimits.loginByIp),
  rateLimit(authRateLimits.loginByEmail),
  asyncHandler(loginHandler)
);
