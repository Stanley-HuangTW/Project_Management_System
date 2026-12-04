-- AlterTable
ALTER TABLE "ExpenseRequest" ADD COLUMN     "actualAmount" INTEGER,
ADD COLUMN     "actualDate" TEXT,
ADD COLUMN     "commitmentId" TEXT,
ADD COLUMN     "expenseId" TEXT,
ADD COLUMN     "settledAt" TIMESTAMP(3),
ADD COLUMN     "settlementNote" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRequest_commitmentId_key" ON "ExpenseRequest"("commitmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRequest_expenseId_key" ON "ExpenseRequest"("expenseId");

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "Commitment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

