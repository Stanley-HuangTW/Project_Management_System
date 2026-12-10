-- AlterTable
ALTER TABLE "User" ADD COLUMN     "canApproveBudget" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Budget" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT;

-- CreateTable
CREATE TABLE "BudgetEstimate" (
    "id" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "category" "CostCategory" NOT NULL,
    "amount" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BudgetEstimate_phaseId_category_key" ON "BudgetEstimate"("phaseId", "category");

-- AddForeignKey
ALTER TABLE "BudgetEstimate" ADD CONSTRAINT "BudgetEstimate_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "BudgetPhase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 既有的人力、材料預算當作已核準(沿用現在的數字),估算先抄一份,這樣升級之後畫面上不會突然出現「待核準」。
INSERT INTO "BudgetEstimate" ("id", "phaseId", "category", "amount", "updatedAt")
SELECT 'est_' || "id", "phaseId", "category", "amount", CURRENT_TIMESTAMP
FROM "Budget"
WHERE "phaseId" IS NOT NULL
  AND ("category" = 'LABOUR' AND "note" = '由人力表計算' OR "category" = 'MATERIAL' AND "note" = '由 BOM 表計算');
