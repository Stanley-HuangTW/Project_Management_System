-- AlterTable
ALTER TABLE "ExpenseApprovalStep" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ExpenseTypeConfig" ADD COLUMN     "stepDefs" JSONB;
