-- AlterTable
ALTER TABLE "RecurringTransaction" ADD COLUMN "anchorDay" INTEGER;

-- Backfill: anchor existing rules to the day of their next run (stored as UTC).
-- A rule that already drifted (e.g. from the 31st to the 3rd) keeps its current day.
UPDATE "RecurringTransaction" SET "anchorDay" = EXTRACT(DAY FROM "nextRunDate")::INTEGER;
