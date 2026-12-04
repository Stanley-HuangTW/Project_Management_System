import { describe, expect, it } from "vitest";
import {
  canSignNow,
  currentStep,
  defaultTypeSetting,
  formatExpenseNumber,
  normalizeSteps,
  planSteps,
  progressText,
  validateExpenseInput,
  validateSettlement,
  type ExpenseDraftInput,
  type StepHolders,
  type StepState,
} from "./expense";

const holders = (over: Partial<StepHolders> = {}): StepHolders => ({ PM: ["pm"], PL: ["pl"], SUPERVISOR: ["boss"], GM: ["gm"], ...over });
const plan = (amount: number, h: StepHolders = holders(), applicantId = "me", setting = defaultTypeSetting()) =>
  planSteps({ setting, amount, applicantId, holders: h });

describe("planSteps", () => {
  it("預設依序 PM → PL → 直屬主管 → 總經理;超過 3000 才有總經理", () => {
    expect(plan(5000).steps.map((s) => s.kind)).toEqual(["PM", "PL", "SUPERVISOR", "GM"]);
    expect(plan(3001).steps.map((s) => s.kind)).toContain("GM");
    const low = plan(3000);
    expect(low.steps.map((s) => s.kind)).toEqual(["PM", "PL", "SUPERVISOR"]);
    expect(low.skipped[0].kind).toBe("GM");
  });

  it("門檻可以調:設成 10000,5000 元就不用總經理", () => {
    const setting = { ...defaultTypeSetting(), gmThreshold: 10000 };
    expect(plan(5000, holders(), "me", setting).steps.map((s) => s.kind)).not.toContain("GM");
    expect(plan(10001, holders(), "me", setting).steps.map((s) => s.kind)).toContain("GM");
  });

  it("每一種可以設不同的關卡與順序", () => {
    const setting = { steps: ["SUPERVISOR" as const, "PM" as const], gmThreshold: 3000 };
    expect(plan(99999, holders(), "me", setting).steps.map((s) => s.kind)).toEqual(["SUPERVISOR", "PM"]);
  });

  it("關卡編號從 1 連續排,略過的不留空號", () => {
    const r = plan(100, holders({ PM: ["me"] }));
    expect(r.steps.map((s) => [s.order, s.kind])).toEqual([[1, "PL"], [2, "SUPERVISOR"]]);
  });

  it("專案沒設 PMD / Team Leader、金額超過門檻卻沒指定總經理:送不出去", () => {
    expect(plan(100, holders({ PM: [] })).problems.join()).toContain("Project Manager");
    expect(plan(100, holders({ PL: [] })).problems.join()).toContain("Project Leader");
    expect(plan(5000, holders({ GM: [] })).problems.join()).toContain("總經理");
    expect(plan(100, holders({ GM: [] })).problems).toEqual([]);
  });

  it("申請人沒有直屬主管:略過那一關,不是錯誤", () => {
    const r = plan(100, holders({ SUPERVISOR: [] }));
    expect(r.problems).toEqual([]);
    expect(r.steps.map((s) => s.kind)).toEqual(["PM", "PL"]);
  });

  it("申請人自己就是 PMD / 主管 / 總經理:那一關略過,不簽自己;有別人在就留下別人", () => {
    expect(plan(5000, holders({ GM: ["me"] })).steps.map((s) => s.kind)).not.toContain("GM");
    const r = plan(100, holders({ PM: ["me", "pm2"] }));
    expect(r.steps[0].approverIds).toEqual(["pm2"]);
  });

  it("同一個人又是 PM 又是 PL:只簽一次", () => {
    const r = plan(100, holders({ PM: ["x"], PL: ["x"] }));
    expect(r.steps.map((s) => s.kind)).toEqual(["PM", "SUPERVISOR"]);
    expect(r.skipped.some((s) => s.kind === "PL")).toBe(true);
  });

  it("全部略過 = 不需要簽核", () => {
    const r = plan(100, holders({ PM: ["me"], PL: ["me"], SUPERVISOR: [] }));
    expect(r.steps).toEqual([]);
    expect(r.problems).toEqual([]);
  });
});

describe("簽核進度", () => {
  const s = (order: number, kind: StepState["kind"], decision: StepState["decision"], who = [kind.toLowerCase()]): StepState => ({ order, kind, approverIds: who, decision });
  const steps = [s(1, "PM", "APPROVED"), s(2, "PL", null), s(3, "SUPERVISOR", null)];

  it("輪到第一個還沒有結果的那一關;有人退回就沒有", () => {
    expect(currentStep(steps)?.kind).toBe("PL");
    expect(currentStep([s(1, "PM", "REJECTED"), s(2, "PL", null)])).toBeNull();
    expect(currentStep([s(1, "PM", "APPROVED")])).toBeNull();
  });

  it("只有輪到的那一關的簽核人現在能簽;後面的關不能搶先", () => {
    expect(canSignNow(steps, "PENDING", "pl")).toBe(true);
    expect(canSignNow(steps, "PENDING", "supervisor")).toBe(false);
    expect(canSignNow(steps, "PENDING", "pm")).toBe(false);
    expect(canSignNow(steps, "APPROVED", "pl")).toBe(false);
  });

  it("進度文字", () => {
    expect(progressText(steps, "PENDING")).toBe("PM 已簽 → PL 簽核中 → 直屬主管 待簽");
    expect(progressText([], "APPROVED")).toBe("不需要簽核");
  });
});

describe("normalizeSteps / 單號", () => {
  it("只留認得的、去掉重複、保持順序", () => {
    expect(normalizeSteps(["GM", "PM", "PM", "X", "SUPERVISOR"])).toEqual(["GM", "PM", "SUPERVISOR"]);
    expect(normalizeSteps("nope")).toEqual([]);
  });
  it("單號補零", () => {
    expect(formatExpenseNumber(7)).toBe("EX-0007");
    expect(formatExpenseNumber(12345)).toBe("EX-12345");
  });
});

describe("validateExpenseInput", () => {
  const base: ExpenseDraftInput = {
    type: "PURCHASE",
    boardId: "b",
    groupId: null,
    itemId: null,
    title: "買線材",
    purpose: "",
    amount: 1200,
    startDate: null,
    endDate: null,
    costDate: "2026-12-10",
    destination: null,
    vendor: null,
  };
  it("正常的內容沒有錯誤", () => {
    expect(validateExpenseInput(base)).toBeNull();
  });
  it("名稱、金額、日期都要對", () => {
    expect(validateExpenseInput({ ...base, title: " " })).toContain("名稱");
    expect(validateExpenseInput({ ...base, amount: 0 })).toContain("金額");
    expect(validateExpenseInput({ ...base, amount: 10.5 })).toContain("金額");
    expect(validateExpenseInput({ ...base, costDate: "12/10" })).toContain("日期");
  });
  it("出差要填起訖日期、結束不能早於開始", () => {
    expect(validateExpenseInput({ ...base, type: "TRAVEL" })).toContain("出差");
    expect(validateExpenseInput({ ...base, type: "TRAVEL", startDate: "2026-12-10", endDate: "2026-12-09" })).toContain("結束");
    expect(validateExpenseInput({ ...base, type: "TRAVEL", startDate: "2026-12-10", endDate: "2026-12-12" })).toBeNull();
  });
});

describe("validateSettlement", () => {
  const ok = { actualAmount: 4800, actualDate: "2026-12-12", note: "" };
  it("實際金額不超過核准的,不用說明", () => {
    expect(validateSettlement(5000, ok)).toBeNull();
    expect(validateSettlement(5000, { ...ok, actualAmount: 5000 })).toBeNull();
  });
  it("超過核准的要寫原因", () => {
    expect(validateSettlement(5000, { ...ok, actualAmount: 5200 })).toContain("說明");
    expect(validateSettlement(5000, { ...ok, actualAmount: 5200, note: "匯率變動" })).toBeNull();
  });
  it("金額與日期要對", () => {
    expect(validateSettlement(5000, { ...ok, actualAmount: 0 })).toContain("實際金額");
    expect(validateSettlement(5000, { ...ok, actualAmount: 10.5 })).toContain("實際金額");
    expect(validateSettlement(5000, { ...ok, actualDate: "12/12" })).toContain("日期");
  });
});
