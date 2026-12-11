-- AlterTable
ALTER TABLE "ExpenseRequest" ADD COLUMN     "settleApproverIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "settleComment" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "settleDecidedAt" TIMESTAMP(3),
ADD COLUMN     "settleDecidedById" TEXT;
