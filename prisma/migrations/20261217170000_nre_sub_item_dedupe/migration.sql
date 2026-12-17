-- 合併重複的 NRE 子項:同一個類別、同一個會計科目底下、名稱完全一樣的,只留一份。
-- 原因:預設子項(nresub_ 開頭)放進來之前,使用者已經自己建了同名的,於是各有一份。
-- 留哪一份:預設的(id 以 nresub_ 開頭)優先,沒有就留最早建的。選了被拿掉那份的報價列,改指向留下來的那份,所以不會有報價因此變成沒有子項。
-- 名稱只差一點點的(多一個空格、標點不同)不算重複,不動。
CREATE TEMP TABLE "_nre_sub_item_keep" AS
SELECT "id", FIRST_VALUE("id") OVER (
         PARTITION BY "category", COALESCE("subject", ''), "name"
         ORDER BY starts_with("id", 'nresub_') DESC, "createdAt", "id"
       ) AS "keepId"
FROM "NreSubItem";

UPDATE "NreLine" AS l
SET "subItemId" = k."keepId"
FROM "_nre_sub_item_keep" AS k
WHERE l."subItemId" = k."id" AND k."id" <> k."keepId";

DELETE FROM "NreSubItem" WHERE "id" IN (SELECT "id" FROM "_nre_sub_item_keep" WHERE "id" <> "keepId");

DROP TABLE "_nre_sub_item_keep";
