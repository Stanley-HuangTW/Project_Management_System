import { describe, expect, it } from "vitest";
import { buildApprovalBudget, percentOf, subUsage, typeOfCategory } from "./expenseApprovalBudget";

const input = {
  budgets: [
    { category: "MATERIAL", amount: 600000 },
    { category: "MATERIAL", amount: 400000 },
    { category: "OUTSOURCING", amount: 100000 },
    { category: "CERTIFICATION", amount: 200000 },
  ],
  commitments: [{ category: "MATERIAL", amount: 150000 }],
  expenses: [{ category: "MATERIAL", amount: 250000 }, { category: "TRAVEL", amount: 5000 }],
  category: "MATERIAL",
  thisAmount: 100000,
};

describe("簽核用的專案預算", () => {
  it("同一大項跨階段加總;委外與認證併成一個大項;沒預算也沒花費的大項不列", () => {
    const r = buildApprovalBudget(input);
    expect(r.categories.map((c) => c.type)).toEqual(["PROTO", "THIRD_PARTY", "TRAVEL"]);
    expect(r.current).toMatchObject({ type: "PROTO", budget: 1000000, spent: 250000, committed: 150000, thisAmount: 100000, remaining: 500000, over: false });
    expect(r.categories[1]).toMatchObject({ budget: 300000, thisAmount: 0 });
    expect(r.total).toMatchObject({ budget: 1300000, spent: 255000, committed: 150000, thisAmount: 100000, remaining: 795000, over: false });
  });

  it("超出預算;沒有核准預算但有花費也算超出", () => {
    expect(buildApprovalBudget({ ...input, thisAmount: 700000 }).current).toMatchObject({ remaining: -100000, over: true });
    expect(buildApprovalBudget({ ...input, category: "TOOLING" }).current).toMatchObject({ type: "TOOLING", budget: 0, over: true });
  });

  it("類別對大項、子項占比", () => {
    expect([typeOfCategory("OTHER"), typeOfCategory("CERTIFICATION"), typeOfCategory("LABOUR")]).toEqual(["EQUIPMENT", "THIRD_PARTY", null]);
    expect(subUsage("PCB 製作", 100000, 30000, 80000)).toMatchObject({ remaining: -10000, over: true });
    expect(subUsage("沒估算", 0, 0, 500).over).toBe(false);
    expect([percentOf(100000, 1000000), percentOf(1, 0)]).toEqual([10, null]);
  });
});
