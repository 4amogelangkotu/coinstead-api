import { z } from "zod";

export const rangeQuerySchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    accountId: z.string().uuid().optional(),
  }),
});
