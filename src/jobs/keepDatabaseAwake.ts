import { prisma } from "../config/db";

// Supabase's free plan pauses a project after about a week with no database
// activity, which takes the whole app down until someone restores it from the
// dashboard (this happened in December 2026). A daily scheduled run of this
// query (see api/keep-alive.ts and the "keep-alive" schedule in vercel.json)
// keeps the project counted as active. It reads one count and writes nothing.
export async function keepDatabaseAwake(): Promise<{ users: number }> {
  const users = await prisma.user.count();
  return { users };
}
