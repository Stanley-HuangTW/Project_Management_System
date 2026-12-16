import { describe, expect, it } from "vitest";
import { buildTypeRows, planSubItemOps, toSubjectDefs } from "./expenseTaxonomy";

const subjects = [
  { code: "6360", name: "材料費", note: "" },
  { code: "6326", name: "雜項購置", note: "x", category: "TOOLING" as const },
];
const items = [
  { id: "a", name: "物料", subject: "6360 材料費" },
  { id: "b", name: "PCB 製作", subject: "6360 材料費" },
  { id: "c", name: "通用備註", subject: "" },
  { id: "d", name: "科目不在清單", subject: "9999 已刪科目" },
];

describe("NRE 大項 → 會計科目 → 子項", () => {
  it("組成樹:子項掛在科目底下,沒掛或科目不在清單的放不指定", () => {
    const rows = buildTypeRows(subjects, items);
    expect(rows.subjects.map((s) => s.subs.map((x) => x.name))).toEqual([["物料", "PCB 製作"], []]);
    expect(rows.orphans.map((x) => x.name)).toEqual(["通用備註", "科目不在清單"]);
  });

  it("沒改任何東西:不用對子項做任何事", () => {
    expect(planSubItemOps(buildTypeRows(subjects, items), items)).toEqual({ upserts: [], deletes: [] });
  });

  it("新增、改名、刪除子項", () => {
    const rows = buildTypeRows(subjects, items);
    rows.subjects[0].subs[0].name = "物料(改)";
    rows.subjects[0].subs.splice(1, 1);
    rows.subjects[1].subs.push({ uid: "n1", name: "新子項" });
    expect(planSubItemOps(rows, items)).toEqual({
      upserts: [{ id: "a", subject: "6360 材料費", name: "物料(改)" }, { subject: "6326 雜項購置", name: "新子項" }],
      deletes: ["b"],
    });
  });

  it("科目改了代碼或名稱:底下的子項跟著改掛的科目;預算類別改了也要重存", () => {
    const rows = buildTypeRows(subjects, items);
    rows.subjects[0].name = "材料費用";
    rows.subjects[1].category = "OTHER";
    rows.subjects[1].subs.push({ uid: "n1", name: "新的" });
    const ops = planSubItemOps(rows, items);
    expect(ops.upserts).toEqual([
      { id: "a", subject: "6360 材料費用", name: "物料" },
      { id: "b", subject: "6360 材料費用", name: "PCB 製作" },
      { subject: "6326 雜項購置", name: "新的" },
    ]);
  });

  it("刪掉科目:底下的子項改成不指定科目,不跟著刪;名稱清空才刪", () => {
    const rows = buildTypeRows(subjects, items);
    const gone = rows.subjects.shift()!;
    rows.orphans.push(...gone.subs.map((s) => ({ ...s, moved: true })));
    rows.orphans[0].name = "  ";
    const ops = planSubItemOps(rows, items);
    expect(ops.upserts).toEqual([{ id: "a", subject: "", name: "物料" }, { id: "b", subject: "", name: "PCB 製作" }]);
    expect(ops.deletes).toEqual(["c"]);
  });

  it("存檔的科目清單不帶畫面專用欄位", () => {
    expect(toSubjectDefs(buildTypeRows(subjects, items).subjects)).toEqual(subjects);
  });
});
