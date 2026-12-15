import { describe, expect, it } from "vitest";
import { buildProjectOverview } from "./expenseOverview";

const base = {
  boards: [
    { id: "a", name: "專案 A" },
    { id: "b", name: "專案 B" },
    { id: "c", name: "專案 C(沒動靜)" },
    { id: "d", name: "專案 D(沒編預算)" },
  ],
  budgets: [
    { boardId: "a", category: "MATERIAL", amount: 60000 },
    { boardId: "a", category: "TRAVEL", amount: 40000 },
    { boardId: "b", category: "MATERIAL", amount: 10000 },
  ],
  commitments: [
    { boardId: "a", category: "MATERIAL", amount: 20000 },
    { boardId: "b", category: "MATERIAL", amount: 8000 },
    { boardId: "d", category: "OTHER", amount: 500 },
  ],
  expenses: [
    { boardId: "a", category: "TRAVEL", amount: 30000 },
    { boardId: "b", category: "MATERIAL", amount: 5000 },
  ],
  requests: [
    { boardId: "a", status: "PENDING", amount: 3000 },
    { boardId: "a", status: "PENDING", amount: 2000 },
    { boardId: "a", status: "APPROVED", amount: 20000 },
    { boardId: "b", status: "REJECTED", amount: 999 },
  ],
};

describe("buildProjectOverview", () => {
  const rows = buildProjectOverview(base);
  const byId = Object.fromEntries(rows.map((r) => [r.boardId, r]));

  it("預算、已承諾、已花、剩餘各專案各自加總", () => {
    expect(byId.a).toMatchObject({ budget: 100000, committed: 20000, spent: 30000, remaining: 50000, usedPct: 50 });
    expect(byId.b).toMatchObject({ budget: 10000, committed: 8000, spent: 5000, remaining: -3000, usedPct: 130 });
  });

  it("各類別明細:加起來等於專案的合計,依固定順序,沒有數字的類別不列", () => {
    expect(byId.a.categories).toEqual([
      { category: "MATERIAL", budget: 60000, committed: 20000, spent: 0, remaining: 40000 },
      { category: "TRAVEL", budget: 40000, committed: 0, spent: 30000, remaining: 10000 },
    ]);
    for (const r of rows) {
      expect(r.categories.reduce((t, c) => t + c.budget, 0)).toBe(r.budget);
      expect(r.categories.reduce((t, c) => t + c.committed, 0)).toBe(r.committed);
      expect(r.categories.reduce((t, c) => t + c.spent, 0)).toBe(r.spent);
    }
    expect(byId.d.categories).toEqual([{ category: "OTHER", budget: 0, committed: 500, spent: 0, remaining: -500 }]);
  });

  it("超支標出來;簽核中的申請另外算件數與金額,不算進預算", () => {
    expect(byId.b.isOver).toBe(true);
    expect(byId.a.isOver).toBe(false);
    expect(byId.a).toMatchObject({ pendingCount: 2, pendingAmount: 5000 });
    expect(byId.b.pendingCount).toBe(0);
  });

  it("完全沒有預算也沒有往來的專案不列;沒編預算卻有花費的列出來並標示", () => {
    expect(byId.c).toBeUndefined();
    expect(byId.d).toMatchObject({ noBudget: true, usedPct: null, isOver: true });
  });

  it("最緊的排前面,沒編預算的排最後", () => {
    expect(rows.map((r) => r.boardId)).toEqual(["b", "a", "d"]);
  });
});
