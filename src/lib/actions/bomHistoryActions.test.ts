import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  existingToday: false,
  lines: [{ id: "l1", parentId: null, name: "主板", vendor: "", partNumber: "", qty: 1, unitPrice: 10, currency: "TWD", fxRate: 1, note: "", deliveryDate: null, extra: {}, order: 1 }] as unknown[],
  created: [] as { data: Record<string, unknown> }[],
  createError: null as { code: string } | null,
  daily: [] as { id: string }[],
  deleted: [] as string[][],
  canEdit: true,
  baselines: 0,
}));

vi.mock("@/shared/lib/timesheet", () => ({ taipeiTodayIso: () => "2026-12-17" }));
vi.mock("@/shared/lib/session", () => ({ requireSession: async () => ({ userId: "u1", role: "MEMBER" }) }));
vi.mock("@/shared/lib/boardAccess", () => ({ requireBoardAccess: async () => undefined }));
vi.mock("@/shared/lib/activityLog", () => ({ logAudit: async () => undefined }));
vi.mock("@/lib/budgetAccessServer", () => ({ hideBudgetOn: async () => false }));
vi.mock("@/lib/boardBudgetRights", () => ({ canEditBoardBudget: async () => state.canEdit }));
vi.mock("@/lib/bomColumnsServer", () => ({ asExtra: (v: unknown) => (v && typeof v === "object" ? v : {}) }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    bomLine: { findMany: async () => state.lines.map((l) => ({ ...(l as object), qty: 1, unitPrice: 10, fxRate: 1 })) },
    bomSnapshot: {
      findUnique: async () => (state.existingToday ? { id: "s0" } : null),
      create: async (args: { data: Record<string, unknown> }) => {
        if (state.createError) throw state.createError;
        state.created.push(args);
        return { id: "new" };
      },
      findMany: async () => state.daily,
      deleteMany: async (args: { where: { id: { in: string[] } } }) => void state.deleted.push(args.where.id.in),
      count: async () => state.baselines,
    },
    budgetPhase: { findFirst: async () => ({ name: "EVT" }) },
    user: { findUnique: async () => ({ name: "Stanley" }) },
  },
}));

import { MAX_DAILY_SNAPSHOTS, recordBomDay } from "../bomHistory";
import { createBomBaseline } from "./bomHistory";

beforeEach(() => {
  state.existingToday = false;
  state.created = [];
  state.createError = null;
  state.daily = [];
  state.deleted = [];
  state.canEdit = true;
  state.baselines = 0;
  state.lines = [{ id: "l1", parentId: null, name: "主板", vendor: "", partNumber: "", qty: 1, unitPrice: 10, currency: "TWD", fxRate: 1, note: "", deliveryDate: null, extra: {}, order: 1 }];
});

describe("recordBomDay:每天第一次修改之前留一份", () => {
  it("今天還沒有:留一份(今天開始時的樣子,key 是 day:日期)", async () => {
    await recordBomDay("b1", "p1", "M3");
    expect(state.created).toHaveLength(1);
    expect(state.created[0].data).toMatchObject({ boardId: "b1", phaseId: "p1", product: "M3", kind: "DAILY", key: "day:2026-12-17", day: "2026-12-17", lineCount: 1 });
  });
  it("今天已經有了:什麼都不做(後面的修改不再覆蓋,留的是修改之前的樣子)", async () => {
    state.existingToday = true;
    await recordBomDay("b1", "p1", "M3");
    expect(state.created).toHaveLength(0);
  });
  it("還沒有任何列的 BOM 不留", async () => {
    state.lines = [];
    await recordBomDay("b1", "p1", "M3");
    expect(state.created).toHaveLength(0);
  });
  it("兩個修改同時搶著留(唯一鍵衝突)算完成;其他錯誤不能讓修改失敗", async () => {
    state.createError = { code: "P2002" };
    await expect(recordBomDay("b1", "p1", "M3")).resolves.toBeUndefined();
    state.createError = { code: "P1001" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(recordBomDay("b1", "p1", "M3")).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it(`每份 BOM 最多留 ${MAX_DAILY_SNAPSHOTS} 天,超過的刪最舊的`, async () => {
    state.daily = [{ id: "old1" }, { id: "old2" }];
    await recordBomDay("b1", "p1", "M3");
    expect(state.deleted).toEqual([["old1", "old2"]]);
  });
});

describe("createBomBaseline:設基準線", () => {
  it("存名稱、設定的人;名稱必填", async () => {
    expect(await createBomBaseline("b1", "M3", "p1", "  ")).toEqual({ error: "請幫基準線取個名字(例如「送審版」「DVT 凍結」)" });
    expect(await createBomBaseline("b1", "M3", "p1", "送審版")).toEqual({ id: "new" });
    expect(state.created[0].data).toMatchObject({ kind: "BASELINE", label: "送審版", createdById: "u1", createdByName: "Stanley", lineCount: 1 });
    expect(String(state.created[0].data.key)).toMatch(/^base:/);
  });
  it("沒有編輯權、BOM 是空的、基準線已經太多:都不能設", async () => {
    state.canEdit = false;
    expect((await createBomBaseline("b1", "M3", "p1", "x")).error).toContain("權限不足");
    state.canEdit = true;
    state.lines = [];
    expect((await createBomBaseline("b1", "M3", "p1", "x")).error).toContain("還沒有任何一列");
    state.lines = [{ id: "l1", parentId: null, name: "主板", vendor: "", partNumber: "", qty: 1, unitPrice: 10, currency: "TWD", fxRate: 1, note: "", deliveryDate: null, extra: {}, order: 1 }];
    state.baselines = 50;
    expect((await createBomBaseline("b1", "M3", "p1", "x")).error).toContain("最多 50 個");
  });
});
