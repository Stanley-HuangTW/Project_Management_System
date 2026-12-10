-- 採購 → A 樣機製作(PROTO)、ID 設計 → D 委外與認證(THIRD_PARTY):換名字,既有申請與設定跟著換
ALTER TYPE "ExpenseRequestType" RENAME VALUE 'PURCHASE' TO 'PROTO';
ALTER TYPE "ExpenseRequestType" RENAME VALUE 'ID_DESIGN' TO 'THIRD_PARTY';

-- AlterTable
ALTER TABLE "ExpenseSetting" ADD COLUMN     "defaultStepDefs" JSONB;

-- AlterTable
ALTER TABLE "ExpenseTypeConfig" ADD COLUMN     "followDefault" BOOLEAN NOT NULL DEFAULT true;

-- 管理者以前存過自己的簽核設定的類別,維持用自己的流程(不改成沿用預設)
UPDATE "ExpenseTypeConfig" SET "followDefault" = false WHERE "stepDefs" IS NOT NULL OR cardinality("steps") > 0;
