-- 完成待辦事項時填的工時,記下是哪一個待辦事項。
ALTER TABLE "TimeEntry" ADD COLUMN "todoItemId" TEXT;
ALTER TABLE "ActivityTimeEntry" ADD COLUMN "riskTodoId" TEXT;

CREATE INDEX "TimeEntry_todoItemId_idx" ON "TimeEntry"("todoItemId");
CREATE INDEX "ActivityTimeEntry_riskTodoId_idx" ON "ActivityTimeEntry"("riskTodoId");

ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_todoItemId_fkey" FOREIGN KEY ("todoItemId") REFERENCES "TodoItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivityTimeEntry" ADD CONSTRAINT "ActivityTimeEntry_riskTodoId_fkey" FOREIGN KEY ("riskTodoId") REFERENCES "RiskTodo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
