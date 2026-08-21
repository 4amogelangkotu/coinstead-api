import { z } from "zod";

export const createSavingsGoalSchema = z.object({
  body: z.object({
    accountId: z.string().uuid(),
    name: z.string().min(1),
    targetAmount: z.number().positive(),
    targetDate: z.string().datetime().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateSavingsGoalSchema = z.object({
  body: z.object({
    accountId: z.string().uuid().optional(),
    name: z.string().min(1).optional(),
    targetAmount: z.number().positive().optional(),
    targetDate: z.string().datetime().nullable().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
