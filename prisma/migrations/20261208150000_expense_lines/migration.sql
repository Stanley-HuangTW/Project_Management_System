-- AlterTable
ALTER TABLE "ExpenseRequest" ADD COLUMN     "actualLines" JSONB,
ADD COLUMN     "lines" JSONB;

-- AlterTable
ALTER TABLE "ExpenseTypeConfig" ADD COLUMN     "subjects" JSONB;
