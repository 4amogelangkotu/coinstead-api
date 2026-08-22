import { z } from "zod";

export const createShoppingListSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(100),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateShoppingListSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(100),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const listIdParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const createItemSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(200),
    estimatedPrice: z.number().nonnegative().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const updateItemSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(200).optional(),
    estimatedPrice: z.number().nonnegative().nullable().optional(),
    checked: z.boolean().optional(),
  }),
  params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const itemIdParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }),
  query: z.object({}).optional(),
});
