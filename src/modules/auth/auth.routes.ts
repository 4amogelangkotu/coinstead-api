import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { loginSchema, registerSchema } from "./auth.schema";
import { loginHandler, registerHandler } from "./auth.controller";

export const authRouter = Router();

authRouter.post("/register", validate(registerSchema), asyncHandler(registerHandler));
authRouter.post("/login", validate(loginSchema), asyncHandler(loginHandler));
