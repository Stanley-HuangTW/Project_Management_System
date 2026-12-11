-- CreateTable
CREATE TABLE "ExpenseBudgetRequest" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "status" "ExpenseRequestStatus" NOT NULL DEFAULT 'PENDING',
    "boardId" TEXT NOT NULL,
    "applicantId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "lines" JSONB NOT NULL,
    "total" INTEGER NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseBudgetRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseBudgetStep" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" "ExpenseStepKind" NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "approverIds" TEXT[],
    "decision" "ExpenseDecision",
    "comment" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "ExpenseBudgetStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBudgetRequest_number_key" ON "ExpenseBudgetRequest"("number");

-- CreateIndex
CREATE INDEX "ExpenseBudgetRequest_boardId_status_idx" ON "ExpenseBudgetRequest"("boardId", "status");

-- CreateIndex
CREATE INDEX "ExpenseBudgetRequest_status_idx" ON "ExpenseBudgetRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBudgetStep_requestId_order_key" ON "ExpenseBudgetStep"("requestId", "order");

-- AddForeignKey
ALTER TABLE "ExpenseBudgetRequest" ADD CONSTRAINT "ExpenseBudgetRequest_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBudgetStep" ADD CONSTRAINT "ExpenseBudgetStep_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ExpenseBudgetRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
