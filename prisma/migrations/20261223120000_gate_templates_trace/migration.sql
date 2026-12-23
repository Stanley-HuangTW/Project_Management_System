-- 閘門範本、必簽單位、DFM/DFR 追溯表
CREATE TYPE "TraceStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'CLOSED');

ALTER TABLE "Gate" ADD COLUMN "templateName" TEXT,
  ADD COLUMN "signerRoles" "GroupRole"[] DEFAULT ARRAY[]::"GroupRole"[],
  ADD COLUMN "signerOrgNodeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "GateCriterion" ADD COLUMN "locked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "GateApprover" ADD COLUMN "required" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "GateTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "criteria" JSONB NOT NULL,
  "signerRoles" "GroupRole"[] DEFAULT ARRAY[]::"GroupRole"[],
  "signerOrgNodeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "order" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GateTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TraceRow" (
  "id" TEXT NOT NULL,
  "boardId" TEXT NOT NULL,
  "order" INTEGER NOT NULL DEFAULT 0,
  "requirement" TEXT NOT NULL DEFAULT '',
  "failureMode" TEXT NOT NULL DEFAULT '',
  "countermeasure" TEXT NOT NULL DEFAULT '',
  "verification" TEXT NOT NULL DEFAULT '',
  "acceptance" TEXT NOT NULL DEFAULT '',
  "ownerId" TEXT,
  "gateId" TEXT,
  "status" "TraceStatus" NOT NULL DEFAULT 'OPEN',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TraceRow_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TraceRow_boardId_idx" ON "TraceRow"("boardId");
CREATE INDEX "TraceRow_gateId_idx" ON "TraceRow"("gateId");
ALTER TABLE "TraceRow" ADD CONSTRAINT "TraceRow_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TraceRow" ADD CONSTRAINT "TraceRow_gateId_fkey" FOREIGN KEY ("gateId") REFERENCES "Gate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "GateTemplate" ("id","name","description","criteria","signerRoles","order","updatedAt") VALUES
('gtpl_stage_1', '概念 出口審查', '定義輸入條件與可靠度目標;高風險項目都有負責人', '[{"text":"使用情境(Mission Profile)已定義:溫濕度、振動、落摔、開關次數、每日使用時數、誤用方式","required":true},{"text":"可靠度目標已量化(例如保固 2 年內失效率 < 1%,信心水準 90%)","required":true},{"text":"製造條件已確認:預計產量、製程、供應商能力、良率與成本目標","required":true},{"text":"歷史問題已盤點:前代產品客退、產線不良、ECN 紀錄","required":true},{"text":"法規與客戶規格已列出","required":true},{"text":"DFR:可靠度目標分配到各模組,盤點新技術與變更點","required":true},{"text":"DFM:製程與供應商可行性已評估","required":true},{"text":"過關條件:高風險項目都有負責人","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER']::"GroupRole"[], 0, CURRENT_TIMESTAMP),
('gtpl_stage_2', '設計 出口審查', 'DFMEA 與 DFM/DFA 審查;高嚴重度項目都有對策與驗證方法', '[{"text":"DFR:DFMEA 完成(用方塊圖與介面矩陣展開,含熱、EMI、線材、公差、韌體與硬體時序)","required":true},{"text":"DFR:降額、熱與應力模擬、FTA","required":true},{"text":"DFM:DFM/DFA 審查、公差疊加、可測性(DFT)","required":true},{"text":"變更點檢討(DRBFM):新材料、新供應商、新製程、新使用環境逐項檢討","required":true},{"text":"製造端、測試、採購、售後在圖面凍結前已參與審查","required":true},{"text":"需要新增功能的對策(自我診斷、保護電路、錯誤紀錄、測試模式)已開工作項目並排人力","required":true},{"text":"過關條件:高嚴重度項目都有對策與驗證方法","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER','QA','ME_DM','HW_DM','SW_DM']::"GroupRole"[], 1, CURRENT_TIMESTAMP),
('gtpl_stage_3', 'EVT 出口審查', '找弱點與試組裝;失效都有根因分析', '[{"text":"DFR:HALT、找弱點、功能邊界測試(含誤用條件)","required":true},{"text":"DFM:試組裝、治具與測試點確認","required":true},{"text":"FMEA 已依設計變更更新","required":true},{"text":"過關條件:失效都有根因分析","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER','QA','ME_DM','HW_DM','SW_DM']::"GroupRole"[], 2, CURRENT_TIMESTAMP),
('gtpl_stage_4', 'DVT 出口審查', '壽命、環境與法規測試;可靠度目標有數據支持', '[{"text":"DFR:壽命 / 加速壽命測試、環境與法規測試(樣本數足以支持目標)","required":true},{"text":"DFM:PFMEA、管制計畫、模具修正","required":true},{"text":"每個高風險都有對應測試,每個測試都說得出在驗哪個風險","required":true},{"text":"過關條件:可靠度目標有數據支持","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER','QA','ME_DM','HW_DM','SW_DM']::"GroupRole"[], 3, CURRENT_TIMESTAMP),
('gtpl_stage_5', 'PVT 出口審查', '量產條件下達標', '[{"text":"DFR:ORT 規劃","required":true},{"text":"DFR:必要時 Burn-in / HASS","required":false},{"text":"DFM:Cpk 達標(常見要求 ≥1.33,關鍵特性 1.67)、良率、MSA","required":true},{"text":"樣品以量產製程組裝(不是手工樣品)","required":true},{"text":"過關條件:量產條件下達標","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER','QA','ME_DM','HW_DM','SW_DM']::"GroupRole"[], 4, CURRENT_TIMESTAMP),
('gtpl_stage_6', '量產 出口審查', '經驗回寫到檢查表與 FMEA', '[{"text":"DFR:客退分析(FRACAS)運作中","required":true},{"text":"DFM:良率與不良趨勢改善","required":true},{"text":"過關條件:經驗回寫到檢查表與 FMEA","required":true}]'::jsonb, ARRAY['PMD','TEAM_LEADER','QA','PMM']::"GroupRole"[], 5, CURRENT_TIMESTAMP);
