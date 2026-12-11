import { handleSchedule } from "@vercel/schedules";
import { keepDatabaseAwake } from "../src/jobs/keepDatabaseAwake";

// Private scheduled function: it has no public URL and only Vercel's scheduler
// can invoke it (the schedule/v1beta trigger in vercel.json). Runs are not
// retried; a failure shows as a 500 in the schedule's execution history.
export const POST = handleSchedule(async (metadata) => {
  const { users } = await keepDatabaseAwake();
  console.log(`${metadata.name} run ${metadata.executionId} for ${metadata.scheduledAt.toISOString()}: database awake, ${users} users`);
});
