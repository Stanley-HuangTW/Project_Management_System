import { describe, expect, it } from "vitest";
import { canCompleteRiskTodo, isRiskTodoCollaborator } from "./riskTodoRules";

describe("canCompleteRiskTodo", () => {
  const owner = { userId: "a", role: "MEMBER" };
  const other = { userId: "b", role: "MEMBER" };

  it("有負責人:只有負責人能勾,管理者可以代勾", () => {
    expect(canCompleteRiskTodo({ assigneeId: "a" }, owner)).toBe(true);
    expect(canCompleteRiskTodo({ assigneeId: "a" }, other)).toBe(false);
    expect(canCompleteRiskTodo({ assigneeId: "a" }, { userId: "b", role: "MANAGER" })).toBe(false);
    expect(canCompleteRiskTodo({ assigneeId: "a" }, { userId: "b", role: "ADMIN" })).toBe(true);
  });

  it("沒指定負責人:誰都能勾", () => {
    expect(canCompleteRiskTodo({ assigneeId: null }, other)).toBe(true);
  });
});

describe("isRiskTodoCollaborator", () => {
  it("所屬單位在協作單位裡才算", () => {
    expect(isRiskTodoCollaborator(["QA", "FAE"], "QA")).toBe(true);
    expect(isRiskTodoCollaborator(["QA"], "ME")).toBe(false);
    expect(isRiskTodoCollaborator(["QA"], null)).toBe(false);
    expect(isRiskTodoCollaborator([], "QA")).toBe(false);
  });
});
