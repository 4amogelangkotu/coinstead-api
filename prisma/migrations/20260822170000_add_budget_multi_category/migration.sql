-- Add new Budget columns (name is nullable for now, backfilled below)
ALTER TABLE "Budget" ADD COLUMN "name" TEXT;
ALTER TABLE "Budget" ADD COLUMN "description" TEXT;

-- New join table: a category belongs to at most one budget at a time
CREATE TABLE "BudgetCategory" (
    "id" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "BudgetCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BudgetCategory_categoryId_key" ON "BudgetCategory"("categoryId");
CREATE INDEX "BudgetCategory_budgetId_idx" ON "BudgetCategory"("budgetId");

ALTER TABLE "BudgetCategory" ADD CONSTRAINT "BudgetCategory_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BudgetCategory" ADD CONSTRAINT "BudgetCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: each existing budget's single category becomes its first (only) BudgetCategory row
INSERT INTO "BudgetCategory" ("id", "budgetId", "categoryId")
SELECT gen_random_uuid()::text, "id", "categoryId" FROM "Budget" WHERE "categoryId" IS NOT NULL;

-- Backfill: name the budget after its (former) single category, so existing
-- budgets keep a sensible label after the multi-category change.
UPDATE "Budget" b SET "name" = c."name" FROM "Category" c WHERE c."id" = b."categoryId";

ALTER TABLE "Budget" ALTER COLUMN "name" SET NOT NULL;

-- Drop the old single-category column and its constraints, now that every
-- budget's category lives in BudgetCategory instead.
ALTER TABLE "Budget" DROP CONSTRAINT "Budget_categoryId_fkey";
DROP INDEX "Budget_userId_categoryId_period_startDate_key";
ALTER TABLE "Budget" DROP COLUMN "categoryId";
