-- AlterTable
ALTER TABLE "RecurringTransaction" ADD COLUMN     "toAccountId" TEXT;

-- CreateIndex
CREATE INDEX "RecurringTransaction_toAccountId_idx" ON "RecurringTransaction"("toAccountId");

-- AddForeignKey
ALTER TABLE "RecurringTransaction" ADD CONSTRAINT "RecurringTransaction_toAccountId_fkey" FOREIGN KEY ("toAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

