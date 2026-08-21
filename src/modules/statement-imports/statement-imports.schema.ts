import { z } from "zod";

export const parseStatementSchema = z.object({
  body: z.object({
    accountId: z.string().uuid(),
    method: z.enum(["auto", "claude", "local"]).optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const importTransactionSchema = z.object({
  date: z.string().datetime(),
  description: z.string().optional(),
  amount: z.number().positive(),
  type: z.enum(["INCOME", "EXPENSE"]),
  categoryId: z.string().uuid().nullable().optional(),
  categoryName: z.string().trim().min(1).max(50).optional(),
});

export const commitStatementImportSchema = z.object({
  body: z.object({
    accountId: z.string().uuid(),
    transactions: z.array(importTransactionSchema).min(1),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});
