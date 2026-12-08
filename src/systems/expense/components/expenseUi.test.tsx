import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExpenseTable } from "./expenseUi";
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
