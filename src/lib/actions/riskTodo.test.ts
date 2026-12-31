import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  session: { userId: "u1", role: "MEMBER" },
  /** 這個人在看板上擔任 PMD / Project Leader 的筆數。 */
  leads: 0,
  updated: [] as unknown[],
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/shared/lib/session", () => ({ requireSession: async () => db.session }));
vi.mock("@/shared/lib/boardAccess", () => ({ requireBoardAccess: async () => {} }));
vi.mock("@/lib/todoAssigneeServer", () => ({ assigneeName: async () => "小明", suggestRiskAssignee: async () => null }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    riskTodo: {
      findUnique: async () => ({ id: "t1", riskId: "r1", text: "確認交期", assigneeId: "owner" }),
      update: (args: unknown) => db.updated.push(args),
    },
    riskEntry: { findUnique: async () => ({ id: "r1", boardId: "b1", title: "交期風險" }) },
    groupRoleAssignment: { count: async () => db.leads },
    activityLogEntry: { create: () => null },
    $transaction: async (list: unknown[]) => list,
  },
}));

import { setRiskTodoAssignee } from "./riskTodo";

beforeEach(() => {
  db.session = { userId: "u1", role: "MEMBER" };
  db.leads = 0;
  db.updated = [];
});

describe("setRiskTodoAssignee", () => {
  it("一般成員(含主管身分)不能改處理者", async () => {
    for (const role of ["MEMBER", "MANAGER"]) {
      db.session = { userId: "u1", role };
      const result = await setRiskTodoAssignee("t1", "u1");
      expect(result.error).toContain("PMD");
    }
    expect(db.updated).toEqual([]);
  });

  it("看板的 PMD / Project Leader 可以改", async () => {
    db.leads = 1;
    expect(await setRiskTodoAssignee("t1", "u2")).toEqual({});
    expect(db.updated).toHaveLength(1);
  });

  it("管理者可以改", async () => {
    db.session = { userId: "u1", role: "ADMIN" };
    expect(await setRiskTodoAssignee("t1", null)).toEqual({});
    expect(db.updated).toHaveLength(1);
  });
});
