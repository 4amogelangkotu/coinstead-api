import { z } from "zod";

const budgetPeriods = ["WEEKLY", "MONTHLY", "YEARLY"] as const;

export const createBudgetSchema = z.object({
  body: z.object({
    categoryId: z.string().uuid(),
    amount: z.number().positive(),
    period: z.enum(budgetPeriods),
    startDate: z.string().datetime().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateBudgetSchema = z.object({
  body: z.object({
    amount: z.number().positive().optional(),
    period: z.enum(budgetPeriods).optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
