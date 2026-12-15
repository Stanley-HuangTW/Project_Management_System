-- 子項改成掛在會計科目底下(NRE 大項 → 會計科目 → 子項 → 細項說明)。資料表不用改:NreSubItem.subject 現在的意思是「掛在哪個會計科目底下」,
-- 空白 = 這一類每個科目底下都選得到。A 樣機製作預設的單一子項,依會計提供的說明拆成四個(物料、PCB 製作、機台模型購買、客製件單體 / 模具費用),
-- 掛在 6360 材料費底下。第一個沿用原來的列(已經有報價選了它的不會斷掉),其餘新增。
UPDATE "NreSubItem" SET "name" = '物料', "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = 'nresub_a_1' AND "name" LIKE '開發階段樣品製作(%';

INSERT INTO "NreSubItem" ("id", "category", "name", "subject", "order", "updatedAt")
SELECT v."id", 'PROTOTYPE', v."name", '6360 材料費', v."order", CURRENT_TIMESTAMP
FROM (VALUES
  ('nresub_a_2', 'PCB 製作', 1),
  ('nresub_a_3', '機台模型購買', 2),
  ('nresub_a_4', '客製件單體 / 模具費用', 3)
) AS v("id", "name", "order")
WHERE EXISTS (SELECT 1 FROM "NreSubItem" WHERE "id" = 'nresub_a_1' AND "name" = '物料')
ON CONFLICT ("id") DO NOTHING;
