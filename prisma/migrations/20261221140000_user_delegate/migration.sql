-- AlterTable
ALTER TABLE "ActivityLogEntry" ADD COLUMN     "onBehalfOfId" TEXT;

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "viaName" TEXT;

-- AlterTable
ALTER TABLE "RiskUpdate" ADD COLUMN     "viaName" TEXT;

-- CreateTable
CREATE TABLE "UserDelegate" (
    "id" TEXT NOT NULL,
    "principalId" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "endDate" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserDelegate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserDelegate_delegateId_idx" ON "UserDelegate"("delegateId");

-- CreateIndex
CREATE UNIQUE INDEX "UserDelegate_principalId_delegateId_key" ON "UserDelegate"("principalId", "delegateId");

-- CreateIndex
CREATE INDEX "ActivityLogEntry_onBehalfOfId_createdAt_idx" ON "ActivityLogEntry"("onBehalfOfId", "createdAt");

-- AddForeignKey
ALTER TABLE "UserDelegate" ADD CONSTRAINT "UserDelegate_principalId_fkey" FOREIGN KEY ("principalId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDelegate" ADD CONSTRAINT "UserDelegate_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
