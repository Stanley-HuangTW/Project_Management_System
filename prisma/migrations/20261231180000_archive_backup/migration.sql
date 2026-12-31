-- 定期封存備份的排程設定
ALTER TABLE "SystemSettings"
  ADD COLUMN "archiveEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "archiveEvery" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "archiveUnit" TEXT NOT NULL DEFAULT 'MONTH',
  ADD COLUMN "archiveStartDate" TEXT,
  ADD COLUMN "archiveHour" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "archiveMinute" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "archiveLastRunDate" TEXT,
  ADD COLUMN "archiveLastError" TEXT;
