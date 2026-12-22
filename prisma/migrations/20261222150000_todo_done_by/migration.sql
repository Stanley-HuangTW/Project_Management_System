-- AlterTable
ALTER TABLE "RiskTodo" ADD COLUMN     "doneAt" TIMESTAMP(3),
ADD COLUMN     "doneByName" TEXT;

-- AlterTable
ALTER TABLE "TodoItem" ADD COLUMN     "doneAt" TIMESTAMP(3),
ADD COLUMN     "doneByName" TEXT;

-- 回填:已經完成的待辦事項,從活動紀錄找最後一次「完成」的時間與人(找不到的留空)。
UPDATE "TodoItem" t SET "doneAt" = l."createdAt", "doneByName" = u."name"
FROM (
  SELECT DISTINCT ON ("todoItemId") "todoItemId", "actorId", "createdAt"
  FROM "ActivityLogEntry"
  WHERE "todoItemId" IS NOT NULL AND position('完成待辦事項:「' IN "message") = 1
  ORDER BY "todoItemId", "createdAt" DESC
) l
LEFT JOIN "User" u ON u."id" = l."actorId"
WHERE t."id" = l."todoItemId" AND t."done";

-- 風險 / 議題的待辦事項的紀錄沒有存待辦事項編號,用同一筆風險 + 待辦事項名稱比對
-- (比「」完成」,才不會把「取消完成」算進去)。
UPDATE "RiskTodo" t SET "doneAt" = l."createdAt", "doneByName" = u."name"
FROM (
  SELECT DISTINCT ON (r."id") r."id" AS "todoId", a."actorId", a."createdAt"
  FROM "RiskTodo" r
  JOIN "ActivityLogEntry" a ON a."riskId" = r."riskId" AND position('」完成待辦事項:「' || r."text" || '」' IN a."message") > 0
  ORDER BY r."id", a."createdAt" DESC
) l
LEFT JOIN "User" u ON u."id" = l."actorId"
WHERE t."id" = l."todoId" AND t."done";
