import { z } from "zod";

const accountTypes = ["CHECKING", "SAVINGS", "CREDIT_CARD", "CASH", "INVESTMENT", "CREDIT_ACCOUNT"] as const;

const liabilityFields = {
  creditLimit: z.number().nonnegative().optional(),
  minimumPayment: z.number().nonnegative().optional(),
  paymentDueDay: z.number().int().min(1).max(31).optional(),
  interestRate: z.number().nonnegative().optional(),
};

export const createAccountSchema = z.object({
  body: z.object({
    name: z.string().min(1),
    type: z.enum(accountTypes),
    balance: z.number().optional(),
    ...liabilityFields,
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateAccountSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    type: z.enum(accountTypes).optional(),
    creditLimit: z.number().nonnegative().nullable().optional(),
    minimumPayment: z.number().nonnegative().nullable().optional(),
    paymentDueDay: z.number().int().min(1).max(31).nullable().optional(),
    interestRate: z.number().nonnegative().nullable().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
