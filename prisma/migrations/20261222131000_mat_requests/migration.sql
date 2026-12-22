-- CreateEnum
CREATE TYPE "MatRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'IN_PROGRESS', 'DONE', 'CANCELED');
-- CreateEnum
CREATE TYPE "MatLineStatus" AS ENUM ('PENDING', 'QUOTING', 'ORDERED', 'PARTIAL', 'RECEIVED', 'ON_HOLD', 'RETURNED', 'CANCELED');
-- CreateEnum
CREATE TYPE "MatEventKind" AS ENUM ('SUBMITTED', 'STATUS', 'ASSIGNED', 'EDITED', 'NOTE');
-- AlterTable
ALTER TABLE "SystemSettings" ALTER COLUMN "enabledNotificationTypes" SET DEFAULT ARRAY['ASSIGNED', 'UPDATED', 'COMMENTED', 'AUTOMATION', 'CREATED', 'DELETED', 'DEADLINE', 'CHAT', 'APPROVAL', 'ISSUE_FLOW', 'MATERIAL_FLOW']::"NotificationType"[];
-- CreateTable
CREATE TABLE "MatRequest" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT '',
    "status" "MatRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "applicantId" TEXT,
    "boardId" TEXT,
    "phaseId" TEXT,
    "product" TEXT NOT NULL DEFAULT '',
    "neededBy" TEXT,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MatRequest_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MatRequestLine" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "partId" TEXT,
    "partNoText" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "spec" TEXT NOT NULL DEFAULT '',
    "qty" DECIMAL(12,3) NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "neededBy" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "bomLineId" TEXT,
    "status" "MatLineStatus" NOT NULL DEFAULT 'PENDING',
    "buyerId" TEXT,
    "vendorId" TEXT,
    "vendorText" TEXT NOT NULL DEFAULT '',
    "poNo" TEXT NOT NULL DEFAULT '',
    "orderedAt" TEXT,
    "etaDate" TEXT,
    "receivedQty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "receivedAt" TEXT,
    "buyerNote" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MatRequestLine_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "MatEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "lineId" TEXT,
    "kind" "MatEventKind" NOT NULL,
    "fromStatus" "MatLineStatus",
    "toStatus" "MatLineStatus",
    "actorId" TEXT,
    "actorName" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatEvent_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "MatRequest_number_key" ON "MatRequest"("number");
-- CreateIndex
CREATE INDEX "MatRequest_applicantId_createdAt_idx" ON "MatRequest"("applicantId", "createdAt");
-- CreateIndex
CREATE INDEX "MatRequest_boardId_idx" ON "MatRequest"("boardId");
-- CreateIndex
CREATE INDEX "MatRequest_status_idx" ON "MatRequest"("status");
-- CreateIndex
CREATE INDEX "MatRequestLine_requestId_order_idx" ON "MatRequestLine"("requestId", "order");
-- CreateIndex
CREATE INDEX "MatRequestLine_status_idx" ON "MatRequestLine"("status");
-- CreateIndex
CREATE INDEX "MatRequestLine_buyerId_status_idx" ON "MatRequestLine"("buyerId", "status");
-- CreateIndex
CREATE INDEX "MatRequestLine_partId_idx" ON "MatRequestLine"("partId");
-- CreateIndex
CREATE INDEX "MatEvent_requestId_createdAt_idx" ON "MatEvent"("requestId", "createdAt");
-- AddForeignKey
ALTER TABLE "MatRequest" ADD CONSTRAINT "MatRequest_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatRequest" ADD CONSTRAINT "MatRequest_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatRequestLine" ADD CONSTRAINT "MatRequestLine_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MatRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatRequestLine" ADD CONSTRAINT "MatRequestLine_partId_fkey" FOREIGN KEY ("partId") REFERENCES "MatPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatRequestLine" ADD CONSTRAINT "MatRequestLine_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatRequestLine" ADD CONSTRAINT "MatRequestLine_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "MatVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "MatEvent" ADD CONSTRAINT "MatEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MatRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 管理者設定過的「開啟的通知類型」清單:補上新類型(跟 ISSUE_FLOW 同做法)。
UPDATE "SystemSettings" SET "enabledNotificationTypes" = array_append("enabledNotificationTypes", 'MATERIAL_FLOW'::"NotificationType")
WHERE NOT ('MATERIAL_FLOW'::"NotificationType" = ANY("enabledNotificationTypes"));
