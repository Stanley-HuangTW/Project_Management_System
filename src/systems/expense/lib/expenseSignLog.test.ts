import { describe, expect, it } from "vitest";
import { budgetSnapshot, buildHistory, diffSnapshots, expenseSnapshot, returnedToMe, type SignEventRow } from "./expenseSignLog";
import { resubmitFields, type BudgetLine } from "./expenseBudget";

const base = {
  title: "EVT1 外殼鋼模",
  typeLabel: "I03 模具與治具",
  boardName: "M-100",
  phaseName: "EVT1",
  lines: [{ subject: "1636", subItem: "外殼鋼模", amount: 500000, note: "上蓋一套" }],
  amount: 500000,
  purpose: "試模",
  startDate: null,
  endDate: null,
  costDate: "2027-01-10",
  destination: null,
  vendor: null,
};

describe("改了什麼(前後兩次送出比)", () => {
  it("金額改了、刪一項、加一項、欄位改了、合計", () => {
    const before = expenseSnapshot({ ...base, lines: [...base.lines, { subject: "6326", amount: 30000 }], amount: 530000 });
    const after = expenseSnapshot({ ...base, lines: [{ ...base.lines[0], amount: 450000, note: "只開上蓋" }, { subject: "6360", amount: 8000 }], amount: 458000, costDate: "2027-02-01" });
    const changes = diffSnapshots(before, after);
    expect(changes).toContainEqual(expect.stringContaining("金額 500,000 → 450,000 元"));
    expect(changes).toContainEqual(expect.stringContaining("說明:上蓋一套 → 只開上蓋"));
    expect(changes).toContainEqual(expect.stringMatching(/^刪除「6326/));
    expect(changes).toContainEqual(expect.stringMatching(/^新增「6360.*8,000 元/));
    expect(changes).toContain("費用產生日期:2027-01-10 → 2027-02-01");
    expect(changes).toContain("合計:530,000 → 458,000 元");
  });

  it("什麼都沒改 → 空", () => {
    expect(diffSnapshots(expenseSnapshot(base), expenseSnapshot(base))).toEqual([]);
  });

  it("同一個會計科目兩列分開比,不會互相蓋掉", () => {
    const two = { ...base, lines: [{ subject: "6360", amount: 100 }, { subject: "6360", amount: 200 }], amount: 300 };
    const changes = diffSnapshots(expenseSnapshot(two), expenseSnapshot({ ...two, lines: [{ subject: "6360", amount: 100 }, { subject: "6360", amount: 250 }], amount: 350 }));
    expect(changes).toHaveLength(2);
    expect(changes[0]).toContain("金額 200 → 250 元");
  });

  it("預算申請單:追加金額與說明的改動", () => {
    const line: BudgetLine = { source: "ADDITION", nreLineId: null, phaseId: "p1", phaseName: "EVT1", label: "I03 模具與治具", description: "滑塊", vendor: null, amount: 40000, previous: 0, category: "TOOLING", reason: "試模後需要", cellBefore: 520000 };
    const changes = diffSnapshots(budgetSnapshot([line], 40000, ""), budgetSnapshot([{ ...line, amount: 30000 }], 30000, "已重新詢價"));
    expect(changes).toContainEqual(expect.stringContaining("金額 40,000 → 30,000 元"));
    expect(changes).toContain("說明:(空白) → 已重新詢價");
    expect(changes).toContain("合計:40,000 → 30,000 元");
  });
});

const row = (over: Partial<SignEventRow>): SignEventRow => ({ id: "e", action: "APPROVE", stepLabel: "PMD", actorName: "王", viaName: null, note: "", snapshot: null, createdAt: new Date("2027-01-01T02:00:00Z"), ...over });

describe("簽核歷程", () => {
  it("第一次是送出;第二次是重新送出,附改了什麼", () => {
    const history = buildHistory([
      row({ id: "1", action: "SUBMIT", stepLabel: "", snapshot: expenseSnapshot(base) }),
      row({ id: "2", action: "RETURN_APPLICANT", note: "金額太高" }),
      row({ id: "3", action: "SUBMIT", stepLabel: "", snapshot: expenseSnapshot({ ...base, lines: [{ ...base.lines[0], amount: 400000 }], amount: 400000 }), note: "重新詢價" }),
    ]);
    expect(history.map((h) => h.title)).toEqual(["送出", "PMD 退回申請人", "修改後重新送出"]);
    expect(history[0].changes).toBeNull();
    expect(history[2].changes).toContain("合計:500,000 → 400,000 元");
    expect(history[2].note).toBe("重新詢價");
  });

  it("退回前一關:最後一筆是它時,提示前一關是誰退的、為什麼;之後有人簽了就不再提示", () => {
    const back = [row({ id: "1", action: "SUBMIT", snapshot: expenseSnapshot(base) }), row({ id: "2", action: "RETURN_PREVIOUS", stepLabel: "總經理", actorName: "林", note: "請確認數量" })];
    expect(returnedToMe(buildHistory(back))).toEqual({ by: "林", stepLabel: "總經理", note: "請確認數量" });
    expect(returnedToMe(buildHistory([...back, row({ id: "3", action: "APPROVE" })]))).toBeNull();
  });
});

describe("修改被退回的預算申請:帶回上次填的內容", () => {
  const line = (over: Partial<BudgetLine>): BudgetLine => ({ source: "MANUAL", nreLineId: null, phaseId: "p1", phaseName: "EVT1", label: "I05 出差費用", description: "手動設定預算", vendor: null, amount: 50000, previous: 0, ...over });

  it("手動設定與追加列帶回;NRE、人力、BOM 由系統重新讀,不帶", () => {
    const fields = resubmitFields([
      line({}),
      line({ label: "I02 物料設備-測試", description: "測試設備", amount: 120000 }),
      line({ source: "ADDITION", label: "I03 模具與治具", description: "滑塊", amount: 40000, category: "TOOLING", reason: "試模後需要" }),
      line({ source: "NRE", nreLineId: "n1" }),
    ]);
    expect(fields.amounts).toEqual({ "p1|TRAVEL": "50000", "p1|OTHER": "120000" });
    expect(fields.descs).toEqual({ p1: "測試設備" });
    expect(fields.additions).toEqual([{ phaseId: "p1", category: "TOOLING", name: "滑塊", amount: "40000", reason: "試模後需要" }]);
  });
});
