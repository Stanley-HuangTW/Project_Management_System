import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "MEMBER",
  lines: [] as {
    id: string;
    category: string;
    appliedAmount: number | null;
    phaseId: string | null;
    description: string;
    phase: { name: string; boardId: string } | null;
  }[],
  budgets: [] as { phaseId: string; category: string; amount: number }[],
  calls: [] as string[],
  audits: [] as string[],
  lastWhere: null as unknown,
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/shared/lib/session", () => ({ requireSession: async () => ({ userId: "u1", role: state.role }) }));
vi.mock("@/shared/lib/activityLog", () => ({
  logAudit: async (_c: string, _u: string, message: string) => void state.audits.push(message),
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    nreLine: {
      findMany: async (args: { where: unknown }) => {
        state.lastWhere = args.where;
        return state.lines;
      },
      update: async (args: { where: { id: string }; data: { appliedAmount: null } }) => void state.calls.push(`line ${args.where.id} appliedAmount=${args.data.appliedAmount}`),
    },
    budget: {
      findMany: async () => state.budgets,
      update: async (args: { where: { phaseId_category: { phaseId: string; category: string } }; data: { amount: number } }) =>
        void state.calls.push(`budget ${args.where.phaseId_category.phaseId} ${args.where.phaseId_category.category} -> ${args.data.amount}`),
      deleteMany: async (args: { where: { phaseId: string; category: string } }) =>
        void state.calls.push(`budget ${args.where.phaseId} ${args.where.category} deleted`),
    },
    $transaction: async (ops: unknown[]) => Promise.all(ops),
  },
}));

import { unapplyNreLines } from "./budget";

const line = (id: string, category: string, applied: number | null, phaseId = "p1") => ({
  id,
  category,
  appliedAmount: applied,
  phaseId,
  description: `項目${id}`,
  phase: { name: phaseId === "p1" ? "EVT" : "DVT", boardId: "b1" },
});

beforeEach(() => {
  state.role = "ADMIN";
  state.lines = [];
  state.budgets = [];
  state.calls = [];
  state.audits = [];
  state.lastWhere = null;
});

describe("unapplyNreLines(管理者把報價退回申請)", () => {
  it("只有管理者可以退回", async () => {
    state.role = "MEMBER";
    await expect(unapplyNreLines({ kind: "phase", id: "p1" }, ["a"])).rejects.toThrow("只有管理者");
    expect(state.calls).toEqual([]);
  });

  it("從那一階段那一類的核准預算減掉當初帶入的金額,並清掉已帶入的標記", async () => {
    state.lines = [line("a", "COMMISSIONED", 300), line("b", "COMMISSIONED", 200)];
    state.budgets = [{ phaseId: "p1", category: "OUTSOURCING", amount: 1000 }];
    const result = await unapplyNreLines({ kind: "phase", id: "p1" }, ["a", "b"]);
    expect(result).toEqual({ unapplied: 2 });
    expect(state.calls).toEqual(["budget p1 OUTSOURCING -> 500", "line a appliedAmount=null", "line b appliedAmount=null"]);
    expect(state.audits[0]).toContain("項目a、項目b");
  });

  it("減到 0 就把那一類的核准預算拿掉;不會減到負的", async () => {
    state.lines = [line("a", "COMMISSIONED", 300)];
    state.budgets = [{ phaseId: "p1", category: "OUTSOURCING", amount: 250 }];
    await unapplyNreLines({ kind: "phase", id: "p1" }, ["a"]);
    expect(state.calls).toContain("budget p1 OUTSOURCING deleted");
  });

  it("人力 / 材料也只減掉報價那一份(核准預算是估算 + 已帶入的報價)", async () => {
    state.lines = [line("a", "LABOUR", 100), line("b", "PROTOTYPE", 40)];
    state.budgets = [
      { phaseId: "p1", category: "LABOUR", amount: 1100 },
      { phaseId: "p1", category: "MATERIAL", amount: 540 },
    ];
    await unapplyNreLines({ kind: "phase", id: "p1" }, ["a", "b"]);
    expect(state.calls).toContain("budget p1 LABOUR -> 1000");
    expect(state.calls).toContain("budget p1 MATERIAL -> 500");
  });

  it("整個專案:各筆報價各自退回它所在階段的核准預算;查詢限定在這塊看板", async () => {
    state.lines = [line("a", "TOOLING", 100, "p1"), line("b", "TOOLING", 70, "p2")];
    state.budgets = [
      { phaseId: "p1", category: "TOOLING", amount: 300 },
      { phaseId: "p2", category: "TOOLING", amount: 70 },
    ];
    await unapplyNreLines({ kind: "board", id: "b1" }, ["a", "b"]);
    expect(state.lastWhere).toMatchObject({ phase: { boardId: "b1" }, appliedAmount: { not: null } });
    expect(state.calls).toContain("budget p1 TOOLING -> 200");
    expect(state.calls).toContain("budget p2 TOOLING deleted");
  });

  it("沒有符合的(還沒帶入的、不在這個範圍的)就什麼都不動;沒選任何一筆也一樣", async () => {
    expect(await unapplyNreLines({ kind: "phase", id: "p1" }, ["x"])).toEqual({ unapplied: 0 });
    expect(await unapplyNreLines({ kind: "phase", id: "p1" }, [])).toEqual({ unapplied: 0 });
    expect(state.calls).toEqual([]);
  });

  it("只支援單一階段或整個專案", async () => {
    expect(await unapplyNreLines({ kind: "item", id: "i1" }, ["a"])).toEqual({ error: "請選單一階段或整個專案" });
  });
});
