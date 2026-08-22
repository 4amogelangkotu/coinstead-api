import { z } from "zod";

const SUPPORTED_CURRENCIES = ["ZAR", "USD", "EUR", "GBP", "AUD", "CAD", "NGN", "KES", "INR", "JPY"] as const;

export const updateMeSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    budgetCycleStartDay: z.number().int().min(1).max(28).optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});
