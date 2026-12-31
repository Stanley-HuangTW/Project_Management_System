-- 風險 / 議題待辦事項的協作單位
CREATE TABLE "RiskTodoUnit" (
    "todoId" TEXT NOT NULL,
    "unitCode" TEXT NOT NULL,

    CONSTRAINT "RiskTodoUnit_pkey" PRIMARY KEY ("todoId","unitCode")
);

CREATE INDEX "RiskTodoUnit_unitCode_idx" ON "RiskTodoUnit"("unitCode");

ALTER TABLE "RiskTodoUnit" ADD CONSTRAINT "RiskTodoUnit_todoId_fkey" FOREIGN KEY ("todoId") REFERENCES "RiskTodo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RiskTodoUnit" ADD CONSTRAINT "RiskTodoUnit_unitCode_fkey" FOREIGN KEY ("unitCode") REFERENCES "OrgUnit"("code") ON DELETE CASCADE ON UPDATE CASCADE;
