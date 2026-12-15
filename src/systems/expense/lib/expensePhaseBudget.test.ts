import { describe, expect, it } from "vitest";
import { checkPhaseBudget, phaseBudgetWarning, phaseForDate } from "./expensePhaseBudget";

describe("階段預算對照", () => {
  it("沒超過:剩餘 = 核准預算 − 已承諾 − 已發生 − 這張", () => {
    const c = checkPhaseBudget({ budget: 100000, committed: 20000, spent: 30000 }, 10000);
    expect(c).toMatchObject({ projected: 60000, remaining: 40000, over: false, noBudget: false });
    expect(phaseBudgetWarning(c, "EVT1", "材料")).toBeNull();
  });
  it("超過:標出超過多少", () => {
    const c = checkPhaseBudget({ budget: 50000, committed: 20000, spent: 30000 }, 5000);
    expect(c).toMatchObject({ over: true, remaining: -5000 });
    expect(phaseBudgetWarning(c, "EVT1", "材料")).toContain("5,000");
  });
  it("沒有核准預算:提醒沒有預算可以對照(這張金額大於 0 才算超過)", () => {
    const c = checkPhaseBudget(undefined, 3000);
    expect(c).toMatchObject({ noBudget: true, over: true });
    expect(phaseBudgetWarning(c, "EVT2", "差旅")).toContain("還沒有核准預算");
    expect(checkPhaseBudget(undefined, 0).over).toBe(false);
  });
  it("費用日期落在哪個階段", () => {
    const phases = [
      { id: "p1", startDate: "2027-01-01", endDate: "2027-03-31" },
      { id: "p2", startDate: "2027-04-01", endDate: "2027-06-30" },
    ];
    expect(phaseForDate(phases, "2027-02-10")).toBe("p1");
    expect(phaseForDate(phases, "2027-04-01")).toBe("p2");
    expect(phaseForDate(phases, "2028-01-01")).toBeNull();
  });
});
