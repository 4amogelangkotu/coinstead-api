import { z } from "zod";

const budgetPeriods = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "CUSTOM"] as const;

export const createBudgetSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1).max(100),
      description: z.string().trim().max(500).optional(),
      categoryIds: z.array(z.string().uuid()).min(1),
      amount: z.number().positive(),
      period: z.enum(budgetPeriods),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().optional(),
    })
    .refine((data) => data.period !== "CUSTOM" || !!data.endDate, {
      message: "endDate is required for a CUSTOM period",
      path: ["endDate"],
    })
    .refine((data) => !data.endDate || !data.startDate || new Date(data.endDate) > new Date(data.startDate), {
      message: "endDate must be after startDate",
      path: ["endDate"],
    }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateBudgetSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: z.string().trim().max(500).nullable().optional(),
      categoryIds: z.array(z.string().uuid()).min(1).optional(),
      amount: z.number().positive().optional(),
      period: z.enum(budgetPeriods).optional(),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().nullable().optional(),
    })
    .refine((data) => data.period !== "CUSTOM" || !!data.endDate, {
      message: "endDate is required when changing the period to CUSTOM",
      path: ["endDate"],
    })
    // Checked again in the service against the stored dates.
    .refine((data) => !data.endDate || !data.startDate || new Date(data.endDate) > new Date(data.startDate), {
      message: "endDate must be after startDate",
      path: ["endDate"],
    }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
