-- CreateEnum
CREATE TYPE "ExpenseSignAction" AS ENUM ('SUBMIT', 'APPROVE', 'RETURN_PREVIOUS', 'RETURN_APPLICANT', 'WITHDRAW', 'SETTLE_SUBMIT', 'SETTLE_APPROVE', 'SETTLE_RETURN', 'SETTLE_WITHDRAW');

-- CreateTable
CREATE TABLE "ExpenseSignEvent" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "requestId" TEXT,
    "budgetRequestId" TEXT,
    "action" "ExpenseSignAction" NOT NULL,
    "stepLabel" TEXT NOT NULL DEFAULT '',
    "actorId" TEXT,
    "actorName" TEXT NOT NULL DEFAULT '',
    "viaName" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseSignEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExpenseSignEvent_requestId_seq_idx" ON "ExpenseSignEvent"("requestId", "seq");

-- CreateIndex
CREATE INDEX "ExpenseSignEvent_budgetRequestId_seq_idx" ON "ExpenseSignEvent"("budgetRequestId", "seq");

-- AddForeignKey
ALTER TABLE "ExpenseSignEvent" ADD CONSTRAINT "ExpenseSignEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ExpenseRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseSignEvent" ADD CONSTRAINT "ExpenseSignEvent_budgetRequestId_fkey" FOREIGN KEY ("budgetRequestId") REFERENCES "ExpenseBudgetRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

