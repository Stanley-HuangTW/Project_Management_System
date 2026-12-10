import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  board: { name: "AMR" } as { name: string } | null,
  approvers: [] as { id: string; email: string; name: string; role: "ADMIN" | "SUPERVISOR" | "MEMBER" }[],
  canOpen: new Set<string>(),
  sent: [] as { userIds: string[]; link: string; message: string; dedupeUnread?: boolean }[],
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    board: { findUnique: async () => state.board },
    user: { findMany: async () => state.approvers },
  },
}));
vi.mock("@/shared/lib/boardAccess", () => ({
  canAccessBoard: async (session: { userId: string }) => state.canOpen.has(session.userId),
}));
vi.mock("@/shared/lib/notify", () => ({
  notifyApproval: async (params: { userIds: string[]; link: string; message: string; dedupeUnread?: boolean }) => {
    state.sent.push(params);
  },
}));

import { notifyBudgetApprovalNeeded } from "./budgetApprovalNotify";

const gm = (id: string) => ({ id, email: `${id}@x.com`, name: id, role: "MEMBER" as const });

beforeEach(() => {
  state.board = { name: "AMR" };
  state.approvers = [gm("g1"), gm("g2")];
  state.canOpen = new Set(["g1", "g2"]);
  state.sent = [];
});

describe("notifyBudgetApprovalNeeded", () => {
  it("通知每位預算核準人,連結開那塊看板的預算頁,同樣的未讀通知不重複發", async () => {
    await notifyBudgetApprovalNeeded("b1", "LABOUR");
    expect(state.sent).toEqual([
      { userIds: ["g1", "g2"], actorId: null, link: "/boards/b1?view=budget", message: "「AMR」的人力預算有新的估算,等你核準", dedupeUnread: true },
    ]);
  });

  it("材料寫出是哪個階段", async () => {
    await notifyBudgetApprovalNeeded("b1", "MATERIAL", "EVT");
    expect(state.sent[0].message).toBe("「AMR」EVT階段的材料預算有新的估算,等你核準");
  });

  it("只通知打得開這塊看板的核準人", async () => {
    state.canOpen = new Set(["g2"]);
    await notifyBudgetApprovalNeeded("b1", "LABOUR");
    expect(state.sent[0].userIds).toEqual(["g2"]);
  });

  it("沒有核準人、沒有人打得開、或看板不存在:不發通知", async () => {
    state.approvers = [];
    await notifyBudgetApprovalNeeded("b1", "LABOUR");
    state.approvers = [gm("g1")];
    state.canOpen = new Set();
    await notifyBudgetApprovalNeeded("b1", "LABOUR");
    state.canOpen = new Set(["g1"]);
    state.board = null;
    await notifyBudgetApprovalNeeded("b1", "LABOUR");
    expect(state.sent).toEqual([]);
  });
});
