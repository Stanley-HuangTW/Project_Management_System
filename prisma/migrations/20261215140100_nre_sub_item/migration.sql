-- AlterTable
ALTER TABLE "NreLine" ADD COLUMN     "subItemId" TEXT,
ADD COLUMN     "subject" TEXT;

-- CreateTable
CREATE TABLE "NreSubItem" (
    "id" TEXT NOT NULL,
    "category" "NreCategory" NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NreSubItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NreSubItem_category_order_idx" ON "NreSubItem"("category", "order");

-- CreateIndex
CREATE INDEX "NreLine_subItemId_idx" ON "NreLine"("subItemId");

-- AddForeignKey
ALTER TABLE "NreLine" ADD CONSTRAINT "NreLine_subItemId_fkey" FOREIGN KEY ("subItemId") REFERENCES "NreSubItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 預設子項(會計提供的「NRE 項目 / 費用內容說明 / 對應的會計科目」對照表)。管理者可以在系統設定修改、新增、刪除。
-- 會計科目用費用申請系統同樣的「代碼 名稱」格式;表上寫「詳 email 說明」、沒有固定科目的子項留空,由填報價的人選。
INSERT INTO "NreSubItem" ("id", "category", "name", "subject", "order", "updatedAt") VALUES
  ('nresub_a_1',  'PROTOTYPE',  '開發階段樣品製作(物料、PCB 製作、機台模型購買、客製件單體 / 模具費用)', '6360 材料費', 0, CURRENT_TIMESTAMP),
  ('nresub_b_1',  'EQUIPMENT',  'RD 測試用設備', NULL, 0, CURRENT_TIMESTAMP),
  ('nresub_b_2',  'EQUIPMENT',  'RD 測試用材料', '6360 材料費', 1, CURRENT_TIMESTAMP),
  ('nresub_b_3',  'EQUIPMENT',  '競品(工程分析 / 拆解研究)', NULL, 2, CURRENT_TIMESTAMP),
  ('nresub_b_4',  'EQUIPMENT',  '市場宣傳 / 文宣費用', '6117 廣告費', 3, CURRENT_TIMESTAMP),
  ('nresub_b_5',  'EQUIPMENT',  '工廠生產用設備 / 治具', NULL, 4, CURRENT_TIMESTAMP),
  ('nresub_c_1',  'TOOLING',    '模具廠商費用(開模 / 開模相關治具)', NULL, 0, CURRENT_TIMESTAMP),
  ('nresub_d_1',  'COMMISSIONED', '委外設計費用(勞務費 / NRE)・申報扣繳', '6390-01 勞務費(申報扣繳)', 0, CURRENT_TIMESTAMP),
  ('nresub_d_2',  'COMMISSIONED', '委外設計費用(勞務費 / NRE)・非申報扣繳', '6390-02 勞務費(非申報扣繳)', 1, CURRENT_TIMESTAMP),
  ('nresub_d_3',  'CERTIFICATION', '委外認證費用', '委外認證費用', 2, CURRENT_TIMESTAMP),
  ('nresub_e_1',  'TRAVEL', '國外出差・交通費', '6313-01 國外旅費-交通費', 0, CURRENT_TIMESTAMP),
  ('nresub_e_2',  'TRAVEL', '國外出差・住宿費', '6313-02 國外旅費-住宿費', 1, CURRENT_TIMESTAMP),
  ('nresub_e_3',  'TRAVEL', '國外出差・日支費', '6313-03 國外旅費-日支費', 2, CURRENT_TIMESTAMP),
  ('nresub_e_4',  'TRAVEL', '國外出差・其他', '6313-04 國外旅費-其他', 3, CURRENT_TIMESTAMP),
  ('nresub_e_5',  'TRAVEL', '國內出差・交通費', '6313-06 國內旅費-交通費', 4, CURRENT_TIMESTAMP),
  ('nresub_e_6',  'TRAVEL', '國內出差・住宿費', '6313-07 國內旅費-住宿費', 5, CURRENT_TIMESTAMP),
  ('nresub_e_7',  'TRAVEL', '國內出差・日支費', '6313-08 國內旅費-日支費', 6, CURRENT_TIMESTAMP),
  ('nresub_e_8',  'TRAVEL', '國內出差・其他', '6313-09 國內旅費-其他', 7, CURRENT_TIMESTAMP),
  ('nresub_e_9',  'TRAVEL', '郵電費', '6315 郵電費', 8, CURRENT_TIMESTAMP),
  ('nresub_e_10', 'TRAVEL', '旅行平安險', '6319-03 保險費-旅平險', 9, CURRENT_TIMESTAMP),
  ('nresub_e_11', 'TRAVEL', '交際費', '6320 交際費', 10, CURRENT_TIMESTAMP);
