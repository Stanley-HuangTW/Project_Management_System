-- CreateTable
CREATE TABLE "TodoNoteEntry" (
    "id" TEXT NOT NULL,
    "todoItemId" TEXT,
    "riskTodoId" TEXT,
    "text" TEXT NOT NULL,
    "authorId" TEXT,
    "legacy" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TodoNoteEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TodoNoteEntry_todoItemId_idx" ON "TodoNoteEntry"("todoItemId");

-- CreateIndex
CREATE INDEX "TodoNoteEntry_riskTodoId_idx" ON "TodoNoteEntry"("riskTodoId");

-- AddForeignKey
ALTER TABLE "TodoNoteEntry" ADD CONSTRAINT "TodoNoteEntry_todoItemId_fkey" FOREIGN KEY ("todoItemId") REFERENCES "TodoItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TodoNoteEntry" ADD CONSTRAINT "TodoNoteEntry_riskTodoId_fkey" FOREIGN KEY ("riskTodoId") REFERENCES "RiskTodo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 既有的單一備註搬成一筆「舊備註」(以前沒有記更新時間,所以標 legacy、時間用待辦事項的建立時間)。
INSERT INTO "TodoNoteEntry" ("id", "todoItemId", "text", "legacy", "createdAt", "updatedAt")
SELECT 'tne_' || "id", "id", "note", true, "createdAt", "createdAt"
FROM "TodoItem"
WHERE "note" IS NOT NULL AND btrim("note") <> '';

INSERT INTO "TodoNoteEntry" ("id", "riskTodoId", "text", "legacy", "createdAt", "updatedAt")
SELECT 'tnr_' || "id", "id", "note", true, "createdAt", "createdAt"
FROM "RiskTodo"
WHERE "note" IS NOT NULL AND btrim("note") <> '';
