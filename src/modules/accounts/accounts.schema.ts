import { z } from "zod";

const accountTypes = ["CHECKING", "SAVINGS", "CREDIT_CARD", "CASH", "INVESTMENT"] as const;

export const createAccountSchema = z.object({
  body: z.object({
    name: z.string().min(1),
    type: z.enum(accountTypes),
    balance: z.number().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateAccountSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    type: z.enum(accountTypes).optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
