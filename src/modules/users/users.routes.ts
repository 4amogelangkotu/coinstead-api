import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { meHandler } from "./users.controller";

export const usersRouter = Router();

usersRouter.get("/me", asyncHandler(meHandler));
