import { describe, expect, it } from "vitest";
import type { RiskRow } from "@/lib/actions/risk";
import { filterAndSortRisks, riskFilterOptions } from "./riskTable";

const row = (id: string, over: Partial<RiskRow>): RiskRow =>
  ({ id, kind: "RISK", status: "OPEN", title: id, description: "", itemName: null, mantis: null, probability: 3, impact: 3, costImpact: null, probabilityPct: null, mitigation: "", ownerName: null, reviewers: [], dueDate: null, ...over }) as RiskRow;

const rows = [
  row("a", { title: "電池交期", ownerName: "王", dueDate: "2027-01-10", reviewers: [{ userId: "1", name: "甲", approvedAt: null }] }),
  row("b", { title: "外殼開模", status: "CLOSED", probability: 5, impact: 5, dueDate: "2026-12-01" }),
  row("c", { title: "韌體", ownerName: "李", status: "MITIGATING" }),
];
const ids = (list: RiskRow[]) => list.map((r) => r.id);

describe("filterAndSortRisks", () => {
  it("沒有條件也沒有排序:原樣", () => {
    expect(ids(filterAndSortRisks(rows, {}, null))).toEqual(["a", "b", "c"]);
  });
  it("各欄條件同時成立", () => {
    expect(ids(filterAndSortRisks(rows, { score: { kind: "range", min: 9, max: 9 }, owner: { kind: "values", values: ["李", ""] } }, null))).toEqual(["c"]);
    expect(ids(filterAndSortRisks(rows, { title: { kind: "text", text: "電池", blank: false } }, null))).toEqual(["a"]);
    expect(ids(filterAndSortRisks(rows, { due: { kind: "date", from: "2027-01-01", to: null } }, null))).toEqual(["a"]);
  });
  it("審查人:任一位符合就算;(空白) 找沒有審查人的", () => {
    expect(ids(filterAndSortRisks(rows, { reviewers: { kind: "values", values: ["甲"] } }, null))).toEqual(["a"]);
    expect(ids(filterAndSortRisks(rows, { reviewers: { kind: "values", values: [""] } }, null))).toEqual(["b", "c"]);
  });
  it("排序:空白的不管升降冪都在最後", () => {
    expect(ids(filterAndSortRisks(rows, {}, { key: "due", dir: "asc" }))).toEqual(["b", "a", "c"]);
    expect(ids(filterAndSortRisks(rows, {}, { key: "due", dir: "desc" }))).toEqual(["a", "b", "c"]);
  });
  it("狀態照流程順序排", () => {
    expect(ids(filterAndSortRisks(rows, {}, { key: "status", dir: "asc" }))).toEqual(["a", "c", "b"]);
  });
  it("挑值選項含(空白),排最後", () => {
    expect(riskFilterOptions(rows, "owner").map((o) => o.label)).toEqual(["王", "李", "(空白)"].sort((a, b) => (a === "(空白)" ? 1 : b === "(空白)" ? -1 : a.localeCompare(b, "zh-Hant"))));
  });
});
