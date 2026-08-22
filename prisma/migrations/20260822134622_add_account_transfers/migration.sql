-- CreateEnum
CREATE TYPE "TransferDirection" AS ENUM ('IN', 'OUT');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "transferDirection" "TransferDirection",
ADD COLUMN     "transferGroupId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_transferGroupId_idx" ON "Transaction"("transferGroupId");
