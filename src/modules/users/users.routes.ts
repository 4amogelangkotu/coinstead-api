import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middleware/validate";
import { changePasswordSchema, updateMeSchema } from "./users.schema";
import { changePasswordHandler, exportDataHandler, meHandler, signOutEverywhereHandler, updateMeHandler } from "./users.controller";

export const usersRouter = Router();

usersRouter.get("/me", asyncHandler(meHandler));
usersRouter.patch("/me", validate(updateMeSchema), asyncHandler(updateMeHandler));
usersRouter.post("/me/change-password", validate(changePasswordSchema), asyncHandler(changePasswordHandler));
usersRouter.get("/me/export", asyncHandler(exportDataHandler));
usersRouter.post("/me/sign-out-everywhere", asyncHandler(signOutEverywhereHandler));
