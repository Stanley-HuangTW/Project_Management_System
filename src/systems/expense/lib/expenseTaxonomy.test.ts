import { describe, expect, it } from "vitest";
import { buildTypeRows, findTaxonomyProblems, forgetSubs, markSubSaved, planSubItemOps, toSubjectDefs } from "./expenseTaxonomy";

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
      upserts: [{ uid: "ia", id: "a", subject: "6360 材料費", name: "物料(改)" }, { uid: "n1", subject: "6326 雜項購置", name: "新子項" }],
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
      { uid: "ia", id: "a", subject: "6360 材料費用", name: "物料" },
      { uid: "ib", id: "b", subject: "6360 材料費用", name: "PCB 製作" },
      { uid: "n1", subject: "6326 雜項購置", name: "新的" },
    ]);
  });

  it("刪掉科目:底下的子項改成不指定科目,不跟著刪;名稱清空才刪", () => {
    const rows = buildTypeRows(subjects, items);
    const gone = rows.subjects.shift()!;
    rows.orphans.push(...gone.subs.map((s) => ({ ...s, moved: true })));
    rows.orphans[0].name = "  ";
    const ops = planSubItemOps(rows, items);
    expect(ops.upserts).toEqual([{ uid: "ia", id: "a", subject: "", name: "物料" }, { uid: "ib", id: "b", subject: "", name: "PCB 製作" }]);
    expect(ops.deletes).toEqual(["c"]);
  });

  it("存檔的科目清單不帶畫面專用欄位", () => {
    expect(toSubjectDefs(buildTypeRows(subjects, items).subjects)).toEqual(subjects);
  });
});

describe("子項重複與存檔後的狀態", () => {
  it("不同會計科目底下的同名子項是不同項目;同一個科目底下同名才擋,兩格都標示", () => {
    const rows = buildTypeRows(subjects, items);
    rows.subjects[1].subs.push({ uid: "n1", name: "物料" });
    expect(findTaxonomyProblems("PROTO", "I01", rows)).toEqual([]);
    rows.subjects[0].subs.push({ uid: "n2", name: " 物料 " });
    const found = findTaxonomyProblems("PROTO", "I01", rows);
    expect(found).toHaveLength(1);
    expect(found[0].targets).toEqual(["PROTO:ia:sub", "PROTO:n2:sub"]);
    expect(found[0].message).toContain("6360 材料費");
  });

  it("科目空白、科目重複、沒有科目都指出欄位", () => {
    const rows = buildTypeRows(subjects, []);
    rows.subjects[1] = { ...rows.subjects[1], code: "6360", name: "材料費" };
    rows.subjects.push({ uid: "x", code: " ", name: "", note: "", subs: [] });
    expect(findTaxonomyProblems("PROTO", "I01", rows).map((p) => p.targets)).toEqual([["PROTO:x:code", "PROTO:x:name"], ["PROTO:s0:code", "PROTO:s0:name", "PROTO:s1:code", "PROTO:s1:name"]]);
    expect(findTaxonomyProblems("PROTO", "I01", { subjects: [], orphans: [] })[0].targets).toEqual(["PROTO:subjects"]);
  });

  it("刪掉又打了同名的子項沿用原本那一筆,不刪也不新增", () => {
    const rows = buildTypeRows(subjects, items);
    rows.subjects[0].subs.splice(0, 1);
    rows.subjects[0].subs.push({ uid: "n1", name: "物料" });
    expect(planSubItemOps(rows, items)).toEqual({ upserts: [{ uid: "n1", id: "a", subject: "6360 材料費", name: "物料" }], deletes: [] });
  });

  it("存成功的記下 id:再存一次不會重建,也不會把剛建的刪掉", () => {
    let rows = buildTypeRows(subjects, items);
    rows.subjects[1].subs.push({ uid: "n1", name: "新子項" });
    rows = markSubSaved(rows, "n1", "new-id", "6326 雜項購置", "新子項");
    expect(planSubItemOps(rows, [...items, { id: "new-id", name: "新子項", subject: "6326 雜項購置" }])).toEqual({ upserts: [], deletes: [] });
  });

  it("刪成功的忘掉 id:名稱清空的那一格之後再打字是新增", () => {
    let rows = buildTypeRows(subjects, items);
    rows.subjects[0].subs[0].name = "";
    rows = forgetSubs(rows, new Set(["a"]));
    rows.subjects[0].subs[0].name = "又打了";
    expect(planSubItemOps(rows, items.slice(1))).toEqual({ upserts: [{ uid: "ia", subject: "6360 材料費", name: "又打了" }], deletes: [] });
  });
});
