
-- CreateEnum
CREATE TYPE "BomSnapshotKind" AS ENUM ('BASELINE', 'DAILY');

-- CreateTable
CREATE TABLE "BomSnapshot" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "kind" "BomSnapshotKind" NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "day" TEXT,
    "lines" JSONB NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BomSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BomSnapshot_boardId_phaseId_product_createdAt_idx" ON "BomSnapshot"("boardId", "phaseId", "product", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BomSnapshot_boardId_phaseId_product_key_key" ON "BomSnapshot"("boardId", "phaseId", "product", "key");

-- AddForeignKey
ALTER TABLE "BomSnapshot" ADD CONSTRAINT "BomSnapshot_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BomSnapshot" ADD CONSTRAINT "BomSnapshot_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "BudgetPhase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

