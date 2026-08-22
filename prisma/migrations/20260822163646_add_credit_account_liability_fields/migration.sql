-- AlterEnum
ALTER TYPE "AccountType" ADD VALUE 'CREDIT_ACCOUNT';

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "creditLimit" DECIMAL(14,2),
ADD COLUMN     "interestRate" DECIMAL(5,2),
ADD COLUMN     "minimumPayment" DECIMAL(14,2),
ADD COLUMN     "paymentDueDay" INTEGER;
