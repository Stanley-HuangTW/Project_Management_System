-- AlterTable
ALTER TABLE "ExpenseApprovalStep" ADD COLUMN     "viaName" TEXT;

-- AlterTable
ALTER TABLE "ExpenseBudgetStep" ADD COLUMN     "viaName" TEXT;

-- AlterTable
ALTER TABLE "ExpenseRequest" ADD COLUMN     "settleViaName" TEXT;
