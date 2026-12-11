import { describe, expect, it } from "vitest";
import { NRE_NOTE, applyApprovedBudget, planApplyApprovedBudget, type ApplyNreLine, type ApplyPlanInput } from "./budgetApply";

const line = (id: string, phaseId: string | null, category: ApplyNreLine["category"], amount: number, appliedAmount: number | null = null): ApplyNreLine => ({
  id,
  phaseId,
  category,
  amount,
  appliedAmount,
});

const base = (over: Partial<ApplyPlanInput> = {}): ApplyPlanInput => ({
  phaseIds: ["p1", "p2"],
  allLines: [],
  selectedLineIds: [],
  budgets: [],
  estimates: [],
  includeLabourEstimate: false,
  includeMaterialEstimate: false,
  ...over,
});

describe("planApplyApprovedBudget: NRE 報價", () => {
  it("每一筆的金額加進那一階段、那一類的核准預算,並記下帶入了多少", () => {
    const lines = [line("a", "p1", "TOOLING", 1000), line("b", "p1", "TOOLING", 500), line("c", "p2", "CERTIFICATION", 300)];
    const plan = planApplyApprovedBudget(base({ allLines: lines, selectedLineIds: ["a", "b", "c"] }));
    expect(plan.lineUpdates).toEqual([
      { id: "a", appliedAmount: 1000 },
      { id: "b", appliedAmount: 500 },
      { id: "c", appliedAmount: 300 },
    ]);
    expect(plan.budgetWrites).toEqual([
      { kind: "set", phaseId: "p1", category: "TOOLING", before: 0, amount: 1500, note: NRE_NOTE, plan: false },
      { kind: "set", phaseId: "p2", category: "CERTIFICATION", before: 0, amount: 300, note: NRE_NOTE, plan: false },
    ]);
  });

  it("手填的核准預算留著、NRE 加在上面,備註保留手填的", () => {
    const plan = planApplyApprovedBudget(
      base({ allLines: [line("a", "p1", "TOOLING", 1000)], selectedLineIds: ["a"], budgets: [{ phaseId: "p1", category: "TOOLING", amount: 200, note: "手動設定" }] })
    );
    expect(plan.budgetWrites).toEqual([{ kind: "set", phaseId: "p1", category: "TOOLING", before: 200, amount: 1200, note: "手動設定", plan: false }]);
  });

  it("已經帶入、金額沒變的略過;金額改了只補差額(可以是負的)", () => {
    const lines = [line("same", "p1", "TOOLING", 1000, 1000), line("up", "p1", "TOOLING", 1500, 1000), line("down", "p2", "CERTIFICATION", 100, 300)];
    const plan = planApplyApprovedBudget(
      base({
        allLines: lines,
        selectedLineIds: ["same", "up", "down"],
        budgets: [
          { phaseId: "p1", category: "TOOLING", amount: 1000, note: NRE_NOTE },
          { phaseId: "p2", category: "CERTIFICATION", amount: 300, note: NRE_NOTE },
        ],
      })
    );
    expect(plan.skipped).toEqual([{ lineId: "same", reason: "已經帶入、金額沒變" }]);
    expect(plan.lineUpdates).toEqual([
      { id: "up", appliedAmount: 1500 },
      { id: "down", appliedAmount: 100 },
    ]);
    expect(plan.budgetWrites).toEqual([
      { kind: "set", phaseId: "p1", category: "TOOLING", before: 1000, amount: 1500, note: NRE_NOTE, plan: false },
      { kind: "set", phaseId: "p2", category: "CERTIFICATION", before: 300, amount: 100, note: NRE_NOTE, plan: false },
    ]);
  });

  it("減到 0 就把那一類的核准預算拿掉;不會減到負的", () => {
    const plan = planApplyApprovedBudget(
      base({ allLines: [line("a", "p1", "TOOLING", 0, 500)], selectedLineIds: ["a"], budgets: [{ phaseId: "p1", category: "TOOLING", amount: 300, note: NRE_NOTE }] })
    );
    expect(plan.lineUpdates).toEqual([{ id: "a", appliedAmount: 0 }]);
    expect(plan.budgetWrites).toEqual([{ kind: "delete", phaseId: "p1", category: "TOOLING", before: 300 }]);
  });

  it("涵蓋整個專案的委託開發、金額 0 的新報價、不是這塊看板的:略過並說明", () => {
    const plan = planApplyApprovedBudget(
      base({ allLines: [line("w", null, "COMMISSIONED", 900), line("z", "p1", "TOOLING", 0)], selectedLineIds: ["w", "z", "ghost"] })
    );
    expect(plan.skipped.map((s) => s.lineId)).toEqual(["w", "z", "ghost"]);
    expect(plan.lineUpdates).toEqual([]);
    expect(plan.budgetWrites).toEqual([]);
  });

  it("沒選的報價列不動,同一個 id 選兩次只算一次", () => {
    const plan = planApplyApprovedBudget(base({ allLines: [line("a", "p1", "TOOLING", 100), line("b", "p1", "TOOLING", 900)], selectedLineIds: ["a", "a"] }));
    expect(plan.lineUpdates).toEqual([{ id: "a", appliedAmount: 100 }]);
    expect(plan.budgetWrites[0]).toMatchObject({ amount: 100 });
  });
});

describe("planApplyApprovedBudget: 人力 / 材料估算", () => {
  it("人力估算變成各階段的核准預算,備註「由人力表計算」", () => {
    const plan = planApplyApprovedBudget(
      base({ includeLabourEstimate: true, estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }, { phaseId: "p2", category: "LABOUR", amount: 400 }] })
    );
    expect(plan.budgetWrites).toEqual([
      { kind: "set", phaseId: "p1", category: "LABOUR", before: 0, amount: 1000, note: "由人力表計算", plan: true },
      { kind: "set", phaseId: "p2", category: "LABOUR", before: 0, amount: 400, note: "由人力表計算", plan: true },
    ]);
  });

  it("沒勾人力 / 材料就不動它們(估算還在、核准預算不變)", () => {
    const plan = planApplyApprovedBudget(base({ estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }, { phaseId: "p1", category: "MATERIAL", amount: 50 }] }));
    expect(plan.budgetWrites).toEqual([]);
  });

  it("估算沒變就不重寫;估算沒了、現有的是算出來的:拿掉", () => {
    const plan = planApplyApprovedBudget(
      base({
        includeLabourEstimate: true,
        estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }],
        budgets: [
          { phaseId: "p1", category: "LABOUR", amount: 1000, note: "由人力表計算" },
          { phaseId: "p2", category: "LABOUR", amount: 700, note: "由人力表計算" },
        ],
      })
    );
    expect(plan.budgetWrites).toEqual([{ kind: "delete", phaseId: "p2", category: "LABOUR", before: 700 }]);
  });

  it("手填的人力預算、又沒有估算:不動", () => {
    const plan = planApplyApprovedBudget(base({ includeLabourEstimate: true, budgets: [{ phaseId: "p1", category: "LABOUR", amount: 123, note: "手動設定" }] }));
    expect(plan.budgetWrites).toEqual([]);
  });

  it("人力:核准預算 = 估算 + 已帶入的 NRE 研發人力工時(再核準估算不會把已帶入的報價蓋掉)", () => {
    const plan = planApplyApprovedBudget(
      base({
        includeLabourEstimate: true,
        estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }],
        allLines: [line("l1", "p1", "LABOUR", 250, 250), line("l2", "p1", "LABOUR", 100)],
        selectedLineIds: ["l2"],
        budgets: [{ phaseId: "p1", category: "LABOUR", amount: 1250, note: "由人力表計算" }],
      })
    );
    expect(plan.lineUpdates).toEqual([{ id: "l2", appliedAmount: 100 }]);
    // 1000 + 250(早就帶入)+ 100(這次),只寫一次,不會重複加。
    expect(plan.budgetWrites).toEqual([{ kind: "set", phaseId: "p1", category: "LABOUR", before: 1250, amount: 1350, note: "由人力表計算", plan: true }]);
  });

  it("材料:估算加打樣與樣品的 NRE;沒勾材料時 NRE 差額直接加在現有的材料預算上", () => {
    const lines = [line("m", "p1", "PROTOTYPE", 300)];
    const withEstimate = planApplyApprovedBudget(
      base({ includeMaterialEstimate: true, estimates: [{ phaseId: "p1", category: "MATERIAL", amount: 1000 }], allLines: lines, selectedLineIds: ["m"] })
    );
    expect(withEstimate.budgetWrites).toEqual([{ kind: "set", phaseId: "p1", category: "MATERIAL", before: 0, amount: 1300, note: "由 BOM 表計算", plan: true }]);
    const without = planApplyApprovedBudget(
      base({ allLines: lines, selectedLineIds: ["m"], budgets: [{ phaseId: "p1", category: "MATERIAL", amount: 1000, note: "由 BOM 表計算" }] })
    );
    expect(without.budgetWrites).toEqual([{ kind: "set", phaseId: "p1", category: "MATERIAL", before: 1000, amount: 1300, note: "由 BOM 表計算", plan: false }]);
  });
});

describe("applyApprovedBudget(在呼叫端的 transaction 裡寫)", () => {
  it("照計畫更新 NRE 列的 appliedAmount、寫核准預算(含核准的人與時間),任何一步丟例外就整個丟出去讓呼叫端 rollback", async () => {
    const calls: string[] = [];
    const at = new Date("2026-12-11T05:00:00Z");
    const tx = {
      budgetPhase: { findMany: async () => [{ id: "p1" }] },
      nreLine: {
        findMany: async () => [{ id: "a", phaseId: "p1", category: "TOOLING", amount: 800, appliedAmount: null }],
        update: async (args: unknown) => void calls.push(`nreLine.update ${JSON.stringify(args)}`),
      },
      budget: {
        findMany: async () => [],
        upsert: async (args: unknown) => void calls.push(`budget.upsert ${JSON.stringify(args)}`),
        deleteMany: async () => void calls.push("budget.deleteMany"),
      },
      budgetEstimate: { findMany: async () => [{ phaseId: "p1", category: "LABOUR", amount: 500 }] },
    };
    const result = await applyApprovedBudget(tx as never, "b1", {
      nreLineIds: ["a"],
      includeLabourEstimate: true,
      includeMaterialEstimate: false,
      approvedById: "boss",
      approvedAt: at,
    });
    expect(result.changed).toBe(2);
    expect(calls[0]).toContain('"appliedAmount":800');
    const upserts = calls.filter((c) => c.startsWith("budget.upsert")).map((c) => JSON.parse(c.slice("budget.upsert ".length)));
    expect(upserts.map((u) => [u.where.phaseId_category.category, u.create.amount, u.create.approvedById, u.update.approvedAt])).toEqual([
      ["LABOUR", 500, "boss", at.toISOString()],
      ["TOOLING", 800, "boss", at.toISOString()],
    ]);

    // 寫的途中失敗:例外原樣丟出(呼叫端的 transaction 會 rollback)。
    const broken = { ...tx, budget: { ...tx.budget, upsert: async () => { throw new Error("db down"); } } };
    await expect(
      applyApprovedBudget(broken as never, "b1", { nreLineIds: ["a"], includeLabourEstimate: false, includeMaterialEstimate: false, approvedById: "boss" })
    ).rejects.toThrow("db down");
  });
});
