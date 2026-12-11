import { z } from "zod";

const transactionTypes = ["INCOME", "EXPENSE", "TRANSFER"] as const;
const frequencies = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;

export const createRecurringSchema = z.object({
  body: z
    .object({
      accountId: z.string().uuid(),
      // TRANSFER only: where the money goes. accountId is where it comes from.
      toAccountId: z.string().uuid().optional(),
      categoryId: z.string().uuid().optional(),
      type: z.enum(transactionTypes),
      amount: z.number().positive(),
      description: z.string().optional(),
      frequency: z.enum(frequencies),
      nextRunDate: z.string().datetime(),
    })
    .superRefine((body, ctx) => {
      if (body.type === "TRANSFER") {
        if (!body.toAccountId) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["toAccountId"], message: "A transfer needs a destination account" });
        }
        if (body.categoryId) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["categoryId"], message: "Transfers are not categorised" });
        }
      } else if (body.toAccountId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["toAccountId"], message: "Only a transfer has a destination account" });
      }
    }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export const updateRecurringSchema = z.object({
  body: z.object({
    amount: z.number().positive().optional(),
    description: z.string().optional(),
    frequency: z.enum(frequencies).optional(),
    nextRunDate: z.string().datetime().optional(),
    active: z.boolean().optional(),
  }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

export const idParamSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});
