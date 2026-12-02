-- AlterTable
ALTER TABLE "SystemSettings" ADD COLUMN     "scheduleSnapshotLastRunDate" TEXT;

-- CreateTable
CREATE TABLE "ScheduleSnapshot" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "data" JSONB NOT NULL,

    CONSTRAINT "ScheduleSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleSnapshot_boardId_day_key" ON "ScheduleSnapshot"("boardId", "day");

-- AddForeignKey
ALTER TABLE "ScheduleSnapshot" ADD CONSTRAINT "ScheduleSnapshot_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;
