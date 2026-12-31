-- 從 Google 日曆匯入、掛到工作項的工時
ALTER TABLE "TimeEntry" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "TimeEntry_userId_externalId_key" ON "TimeEntry"("userId", "externalId");
