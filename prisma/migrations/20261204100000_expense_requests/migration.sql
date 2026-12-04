-- CreateEnum
CREATE TYPE "ExpenseRequestType" AS ENUM ('TRAVEL', 'PURCHASE', 'TOOLING', 'ID_DESIGN');

-- CreateEnum
CREATE TYPE "ExpenseRequestStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELED', 'SETTLING', 'SETTLED');

-- CreateEnum
CREATE TYPE "ExpenseStepKind" AS ENUM ('PM', 'PL', 'SUPERVISOR', 'GM');

-- CreateEnum
CREATE TYPE "ExpenseDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "ExpenseTypeConfig" (
    "type" "ExpenseRequestType" NOT NULL,
    "steps" "ExpenseStepKind"[],
    "gmThreshold" INTEGER NOT NULL DEFAULT 3000,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseTypeConfig_pkey" PRIMARY KEY ("type")
);

-- CreateTable
CREATE TABLE "ExpenseSetting" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "gmUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseRequest" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "type" "ExpenseRequestType" NOT NULL,
    "status" "ExpenseRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "applicantId" TEXT,
    "boardId" TEXT NOT NULL,
    "groupId" TEXT,
    "itemId" TEXT,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT '',
    "category" "CostCategory" NOT NULL,
    "amount" INTEGER NOT NULL,
    "startDate" TEXT,
    "endDate" TEXT,
    "costDate" TEXT NOT NULL,
    "destination" TEXT,
    "vendor" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseApprovalStep" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" "ExpenseStepKind" NOT NULL,
    "approverIds" TEXT[],
    "decision" "ExpenseDecision",
    "comment" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "ExpenseApprovalStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRequest_number_key" ON "ExpenseRequest"("number");

-- CreateIndex
CREATE INDEX "ExpenseRequest_applicantId_createdAt_idx" ON "ExpenseRequest"("applicantId", "createdAt");

-- CreateIndex
CREATE INDEX "ExpenseRequest_boardId_status_idx" ON "ExpenseRequest"("boardId", "status");

-- CreateIndex
CREATE INDEX "ExpenseRequest_status_idx" ON "ExpenseRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseApprovalStep_requestId_order_key" ON "ExpenseApprovalStep"("requestId", "order");

-- AddForeignKey
ALTER TABLE "ExpenseSetting" ADD CONSTRAINT "ExpenseSetting_gmUserId_fkey" FOREIGN KEY ("gmUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRequest" ADD CONSTRAINT "ExpenseRequest_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseApprovalStep" ADD CONSTRAINT "ExpenseApprovalStep_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ExpenseRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseApprovalStep" ADD CONSTRAINT "ExpenseApprovalStep_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

