-- AlterTable
ALTER TABLE "GateCriterion" ADD COLUMN     "dueDate" TEXT,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "remindedStage" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "GateCriterionAttachment" (
    "id" TEXT NOT NULL,
    "criterionId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GateCriterionAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GateCriterionAttachment_criterionId_idx" ON "GateCriterionAttachment"("criterionId");

-- AddForeignKey
ALTER TABLE "GateCriterionAttachment" ADD CONSTRAINT "GateCriterionAttachment_criterionId_fkey" FOREIGN KEY ("criterionId") REFERENCES "GateCriterion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
