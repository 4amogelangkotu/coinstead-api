import { z } from "zod";

export const createCategoryRuleSchema = z.object({
  body: z.object({
    keyword: z.string().trim().min(1).max(100),
    categoryId: z.string().uuid(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateCategoryRuleSchema = z.object({
  body: z.object({
    keyword: z.string().trim().min(1).max(100).optional(),
    categoryId: z.string().uuid().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
