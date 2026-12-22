-- 代理人改成可以設定起始與結束時間(台北時間 "YYYY-MM-DDTHH:mm")。原本的到期日(含當天)轉成當天 23:59。
ALTER TABLE "UserDelegate" ADD COLUMN     "startAt" TEXT;
ALTER TABLE "UserDelegate" RENAME COLUMN "endDate" TO "endAt";
UPDATE "UserDelegate" SET "endAt" = "endAt" || 'T23:59' WHERE "endAt" IS NOT NULL;
