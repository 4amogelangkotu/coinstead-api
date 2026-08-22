import { z } from "zod";

const transactionTypes = ["INCOME", "EXPENSE", "TRANSFER"] as const;
const creatableTransactionTypes = ["INCOME", "EXPENSE"] as const;
const sortFields = ["date", "description", "account", "category", "type", "amount"] as const;
const sortDirections = ["asc", "desc"] as const;

export const listTransactionsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    accountId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    type: z.enum(transactionTypes).optional(),
    search: z.string().trim().min(1).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
    sortBy: z.enum(sortFields).optional(),
    sortDir: z.enum(sortDirections).optional(),
  }),
});

export const createTransactionSchema = z.object({
  body: z.object({
    accountId: z.string().uuid(),
    categoryId: z.string().uuid().optional(),
    type: z.enum(creatableTransactionTypes),
    amount: z.number().positive(),
    description: z.string().optional(),
    date: z.string().datetime().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const createTransferSchema = z.object({
  body: z.object({
    fromAccountId: z.string().uuid(),
    toAccountId: z.string().uuid(),
    amount: z.number().positive(),
    description: z.string().optional(),
    date: z.string().datetime().optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateTransactionSchema = z.object({
  body: z.object({
    categoryId: z.string().uuid().nullable().optional(),
    description: z.string().optional(),
    date: z.string().datetime().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
