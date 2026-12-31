import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExpenseStages, ExpenseSteps, ExpenseTable, SignHistory, StepProgress, nreItemText } from "./expenseUi";
import { applySubItem, subItemsForSubject } from "./ExpenseLinesEditor";
import { PhaseBudgetPanel } from "./PhaseBudgetPanel";
import { checkPhaseBudget } from "@/systems/expense/lib/expensePhaseBudget";
import type { ExpenseRequestDto } from "@/systems/expense/actions/expense";

const row = (over: Partial<ExpenseRequestDto>): ExpenseRequestDto =>
  ({
    id: "r1",
    numberLabel: "EX-0001",
    type: "TRAVEL",
    typeLabel: "出差申請",
    title: "工研院交機",
    boardName: "PS30",
    groupName: "POC",
    applicantName: "王小明",
    amount: 11000,
    actualAmount: null,
    status: "DRAFT",
    progress: "",
    canEdit: true,
    ...over,
  }) as ExpenseRequestDto;

function html(rows: ExpenseRequestDto[]) {
  return renderToStaticMarkup(<ExpenseTable rows={rows} empty="沒有申請" />);
}

describe("申請單列表的狀態欄", () => {
  it("草稿(自己的):點狀態直接進到修改畫面", () => {
    const out = html([row({})]);
    expect(out).toContain('href="/expense/r1?edit=1"');
    expect(out).toContain("data-expense-status-edit");
    expect(out).toContain("草稿");
  });

  it("被退回的(自己的)也一樣可以點", () => {
    expect(html([row({ status: "REJECTED" })])).toContain('href="/expense/r1?edit=1"');
  });

  it("不能修改的(簽核中、已核准、別人的草稿)狀態不是連結", () => {
    for (const over of [{ status: "PENDING" as const, canEdit: false }, { status: "APPROVED" as const, canEdit: false }, { status: "DRAFT" as const, canEdit: false }]) {
      expect(html([row(over)])).not.toContain("data-expense-status-edit");
    }
  });

  it("單號與名稱仍然連到申請單(不帶 edit)", () => {
    const out = html([row({})]);
    expect(out).toContain('href="/expense/r1"');
  });
});

describe("子項帶出科目", () => {
  const subjects = [{ code: "6360", name: "材料費", note: "" }, { code: "6326", name: "雜項購置", note: "" }];
  it("子項綁的科目在清單裡:換成它,細部資訊空著就帶子項名稱", () => {
    const r = applySubItem({ subject: "", amount: "100", note: "" }, { name: "RD 測試用材料", subject: "6360 材料費" }, subjects);
    expect(r).toEqual({ subject: "6360 材料費", amount: "100", note: "RD 測試用材料", subItem: "RD 測試用材料" });
  });
  it("細部資訊已經有字就不蓋掉;子項的科目不在清單裡就保留原來選的科目", () => {
    const r = applySubItem({ subject: "6326 雜項購置", amount: "", note: "我寫的" }, { name: "別的", subject: "9999 不存在" }, subjects);
    expect(r).toMatchObject({ subject: "6326 雜項購置", note: "我寫的" });
  });
});

describe("子項依會計科目列出", () => {
  const subs = [
    { id: "1", category: "PROTOTYPE" as const, name: "PCB 製作", subject: "6360 材料費", order: 0 },
    { id: "2", category: "PROTOTYPE" as const, name: "機台模型購買", subject: "1681 研發測試用設備成本", order: 1 },
    { id: "3", category: "PROTOTYPE" as const, name: "其他備註", subject: "", order: 2 },
  ];
  it("選了科目:只列掛在這個科目底下的,沒指定科目的子項不列", () => {
    expect(subItemsForSubject(subs, "6360 材料費").map((s) => s.id)).toEqual(["1"]);
    expect(subItemsForSubject(subs, "6326 雜項購置")).toEqual([]);
  });
  it("還沒選科目:全部列出(選了掛在某科目的子項,科目會跟著帶出)", () => {
    expect(subItemsForSubject(subs, "")).toHaveLength(3);
  });
});

describe("簽核進度", () => {
  const step = (order: number, label: string, decision: "APPROVED" | "REJECTED" | null) => ({ order, kind: "ROLE" as const, kindLabel: label, label, approverIds: [], approverNames: ["王大明"], decision, comment: "", decidedByName: decision ? "王大明" : null, decidedAt: decision ? "2026-12-11T09:00:00.000Z" : null, viaName: null as string | null });
  it("每一關一個標籤:已簽、現在輪到、待簽各有狀態", () => {
    const out = renderToStaticMarkup(<StepProgress status="PENDING" steps={[step(1, "PMD", "APPROVED"), step(2, "Project Leader", null), step(3, "總經理", null)]} />);
    expect(out).toContain('data-step-state="approved"');
    expect(out).toContain('data-step-state="current"');
    expect(out).toContain('data-step-state="waiting"');
    expect(out).toContain("Project Leader");
  });
  it("退回標紅;沒有關卡的核准寫不需要簽核", () => {
    expect(renderToStaticMarkup(<StepProgress status="REJECTED" steps={[step(1, "PMD", "REJECTED")]} />)).toContain('data-step-state="rejected"');
    expect(renderToStaticMarkup(<StepProgress status="APPROVED" steps={[]} />)).toContain("不需要簽核");
  });
});

describe("費用的兩個階段", () => {
  const base = { amount: 3000, lines: [{ subject: "交通", amount: 1000 }, { subject: "住宿", amount: 2000 }], actualLines: [], actualAmount: null, actualDate: null, settledAt: null, settlementNote: "" };
  const stages = (over: Partial<ExpenseRequestDto>) => renderToStaticMarkup(<ExpenseStages request={{ ...base, ...over } as ExpenseRequestDto} />);

  it("已核准、還沒核銷:預估列出各科目,已發生寫尚未發生", () => {
    const out = stages({ status: "APPROVED" });
    expect(out).toContain("交通");
    expect(out).toContain("住宿");
    expect(out).toContain("尚未實際發生");
    expect(out).toContain("尚未發生。向公司 ERP 請款");
  });

  it("核銷超過預估、等老闆再次同意:顯示待同意的明細,還不算已發生", () => {
    const out = stages({ status: "SETTLING", actualAmount: 3500, actualDate: "2026-12-12", actualLines: [{ subject: "交通", amount: 3500 }], settleApproverNames: ["陳總"], settleComment: "" });
    expect(out).toContain("等 陳總 再次同意");
    expect(out).toContain("實際合計(待同意)");
    expect(out).not.toContain("費用已經發生");
  });

  it("再次同意被退回:顯示原因", () => {
    const out = stages({ status: "APPROVED", settleComment: "請補說明", settleDecidedByName: "陳總" });
    expect(out).toContain("被陳總退回:請補說明");
  });

  it("已核銷:已發生列出實際明細與差額", () => {
    const out = stages({ status: "SETTLED", actualAmount: 3500, actualDate: "2026-12-12", actualLines: [{ subject: "交通", amount: 1500 }, { subject: "住宿", amount: 2000 }] });
    expect(out).toContain("費用已經發生");
    expect(out).toContain("1,500");
    expect(out).toContain("比預估的多 500 元");
  });
});

describe("申請單詳情的 NRE 項目", () => {
  const item = { title: "PCB 打樣", subItem: "PCB 製作", phaseName: "EVT1", amount: 100000 };

  it("沒指定、指定(看得到 / 看不到金額)、原本的項目不在了", () => {
    expect(nreItemText({ nreLineId: null, nreItem: null })).toBe("未指定(只掛到大項)");
    expect(nreItemText({ nreLineId: "n1", nreItem: item })).toBe("PCB 打樣(PCB 製作) · EVT1 · 報價 100,000 元");
    expect(nreItemText({ nreLineId: "n1", nreItem: { ...item, subItem: null, phaseName: null, amount: null } })).toBe("PCB 打樣 · 整個專案");
    expect(nreItemText({ nreLineId: "n1", nreItem: null })).toBe("原本歸的項目已經不在 NRE 報價單上");
  });
});

describe("超支時的「申請追加預算」", () => {
  const panel = (thisAmount: number, addHref: string | null) =>
    renderToStaticMarkup(<PhaseBudgetPanel phaseName="EVT1" categoryLabel="模具與治具" check={checkPhaseBudget({ budget: 100, committed: 0, spent: 0 }, thisAmount)} warning={null} linked addHref={addHref} />);
  it("超過核准預算、而且可以提(有連結)才顯示", () => {
    expect(panel(150, "/expense/budget/new?boardId=b1")).toContain("data-budget-add");
    expect(panel(150, null)).not.toContain("data-budget-add");
    expect(panel(80, "/expense/budget/new?boardId=b1")).not.toContain("data-budget-add");
  });
});

describe("簽核歷程與退回提示", () => {
  const event = { stepLabel: "", viaName: null, note: "", changes: null, at: "2027-01-01T02:00:00.000Z" };
  const history = [
    { ...event, id: "1", action: "SUBMIT" as const, title: "送出", actorName: "陳PL" },
    { ...event, id: "2", action: "SUBMIT" as const, title: "修改後重新送出", actorName: "陳PL", changes: ["合計:500,000 → 400,000 元"] },
    { ...event, id: "3", action: "RETURN_PREVIOUS" as const, title: "總經理 退回前一關", stepLabel: "總經理", actorName: "林總", note: "請確認數量", viaName: null },
  ];

  it("歷程列出每一步、台北時間、備註與改了什麼", () => {
    const out = renderToStaticMarkup(<SignHistory history={history} />);
    for (const text of ["簽核歷程", "2027-01-01 10:00", "修改後重新送出", "合計:500,000 → 400,000 元", "請確認數量"]) expect(out).toContain(text);
  });

  it("沒有歷程就什麼都不畫", () => {
    expect(renderToStaticMarkup(<SignHistory history={[]} />)).toBe("");
  });

  it("剛退回前一關:簽核區提示誰退的、為什麼", () => {
    const out = renderToStaticMarkup(<ExpenseSteps request={{ status: "PENDING", steps: [], history }} />);
    expect(out).toContain("data-returned-notice");
    expect(out).toContain("請確認數量");
  });
});
