import { describe, expect, it } from "vitest";
import { describeFilter, isFilterActive, matchesFilter, visibleLineIds, type ColumnFilter } from "./bomFilter";

describe("isFilterActive", () => {
  it("空的條件不算有篩", () => {
    expect(isFilterActive(undefined)).toBe(false);
    expect(isFilterActive({ kind: "text", text: "  ", blank: false })).toBe(false);
    expect(isFilterActive({ kind: "range", min: null, max: null })).toBe(false);
    expect(isFilterActive({ kind: "date", from: null, to: null })).toBe(false);
    expect(isFilterActive({ kind: "values", values: [] })).toBe(false);
  });
  it("有任何限制就算", () => {
    expect(isFilterActive({ kind: "text", text: "a", blank: false })).toBe(true);
    expect(isFilterActive({ kind: "text", text: "", blank: true })).toBe(true);
    expect(isFilterActive({ kind: "range", min: 0, max: null })).toBe(true);
    expect(isFilterActive({ kind: "has", has: false })).toBe(true);
  });
});

describe("matchesFilter", () => {
  it("文字:包含、不分大小寫、多個關鍵字都要有;只看空白", () => {
    const f: ColumnFilter = { kind: "text", text: "usb type", blank: false };
    expect(matchesFilter("USB TYPE-C 連接線", f)).toBe(true);
    expect(matchesFilter("USB 連接線", f)).toBe(false);
    expect(matchesFilter(null, { kind: "text", text: "", blank: true })).toBe(true);
    expect(matchesFilter("x", { kind: "text", text: "", blank: true })).toBe(false);
  });
  it("數字:最小 / 最大(含),字串數字也認;不是數字的格子不符合", () => {
    const f: ColumnFilter = { kind: "range", min: 2, max: 10 };
    expect(matchesFilter(2, f)).toBe(true);
    expect(matchesFilter("10", f)).toBe(true);
    expect(matchesFilter("1,000", f)).toBe(false);
    expect(matchesFilter(11, f)).toBe(false);
    expect(matchesFilter(null, f)).toBe(false);
    expect(matchesFilter("abc", { kind: "range", min: 0, max: null })).toBe(false);
  });
  it("日期:從 ~ 到(含),沒有日期的格子不符合", () => {
    const f: ColumnFilter = { kind: "date", from: "2026-11-01", to: "2026-11-30" };
    expect(matchesFilter("2026-11-01", f)).toBe(true);
    expect(matchesFilter("2026-11-30T00:00:00Z", f)).toBe(true);
    expect(matchesFilter("2026-12-01", f)).toBe(false);
    expect(matchesFilter("", f)).toBe(false);
  });
  it("挑選值:空白用空字串代表", () => {
    const f: ColumnFilter = { kind: "values", values: ["TWD", ""] };
    expect(matchesFilter("TWD", f)).toBe(true);
    expect(matchesFilter(null, f)).toBe(true);
    expect(matchesFilter("USD", f)).toBe(false);
  });
  it("有 / 沒有:勾選與檔案附件", () => {
    expect(matchesFilter(true, { kind: "has", has: true })).toBe(true);
    expect(matchesFilter(null, { kind: "has", has: true })).toBe(false);
    expect(matchesFilter(false, { kind: "has", has: false })).toBe(true);
    expect(matchesFilter(true, { kind: "has", has: false })).toBe(false);
  });
});

describe("visibleLineIds:符合的列連同上層一起留著", () => {
  // root
  //  ├ a (電池模組)
  //  │  ├ a1 (電芯 A)
  //  │  └ a2 (保護板)
  //  └ b (外殼)
  const nodes = [
    { id: "root", parentId: null },
    { id: "a", parentId: "root" },
    { id: "a1", parentId: "a" },
    { id: "a2", parentId: "a" },
    { id: "b", parentId: "root" },
  ];
  const names: Record<string, string> = { root: "整機", a: "電池模組", a1: "電芯 A", a2: "保護板", b: "外殼" };
  const valueOf = (id: string, key: string) => (key === "name" ? names[id] : null);

  it("沒有有效條件:null(全部顯示)", () => {
    expect(visibleLineIds(nodes, {}, valueOf)).toBeNull();
    expect(visibleLineIds(nodes, { name: { kind: "text", text: "", blank: false } }, valueOf)).toBeNull();
  });
  it("符合的葉節點:連同所有上層", () => {
    const out = visibleLineIds(nodes, { name: { kind: "text", text: "電芯", blank: false } }, valueOf)!;
    expect([...out].sort()).toEqual(["a", "a1", "root"]);
  });
  it("符合的上層自己:只有它與它的上層,底下沒符合的子項目不顯示", () => {
    const out = visibleLineIds(nodes, { name: { kind: "text", text: "電池", blank: false } }, valueOf)!;
    expect([...out].sort()).toEqual(["a", "root"]);
  });
  it("多個欄位的條件同時成立(且)", () => {
    const qty: Record<string, number> = { root: 1, a: 1, a1: 4, a2: 1, b: 1 };
    const v = (id: string, key: string) => (key === "name" ? names[id] : qty[id]);
    const out = visibleLineIds(
      nodes,
      { name: { kind: "text", text: "電", blank: false }, qty: { kind: "range", min: 2, max: null } },
      v
    )!;
    expect([...out].sort()).toEqual(["a", "a1", "root"]);
  });
  it("沒有任何符合:空集合(不是 null)", () => {
    const out = visibleLineIds(nodes, { name: { kind: "text", text: "不存在", blank: false } }, valueOf)!;
    expect(out.size).toBe(0);
  });
  it("資料繞成圈也不會卡住", () => {
    const loop = [
      { id: "x", parentId: "y" },
      { id: "y", parentId: "x" },
    ];
    const out = visibleLineIds(loop, { name: { kind: "text", text: "x", blank: false } }, () => "x")!;
    expect(out.size).toBe(2);
  });
});

describe("describeFilter", () => {
  it("白話說明", () => {
    expect(describeFilter({ kind: "text", text: " 電 ", blank: false })).toBe("包含「電」");
    expect(describeFilter({ kind: "range", min: 1, max: null })).toBe("≥ 1");
    expect(describeFilter({ kind: "range", min: 1, max: 5 })).toBe("1 ~ 5");
    expect(describeFilter({ kind: "values", values: ["TWD", ""] })).toBe("TWD、(空白)");
    expect(describeFilter({ kind: "has", has: false })).toBe("沒有");
  });
});

import { compareForSort, sortedBy } from "./bomFilter";

describe("排序", () => {
  const names = ["零件 10", "零件 2", "", "零件 1", null as unknown as string];
  it("升冪:自然順序(2 在 10 前面),空白在最後", () => {
    expect(sortedBy(names, (n) => n, "asc")).toEqual(["零件 1", "零件 2", "零件 10", "", null]);
  });
  it("降冪:順序反過來,空白還是在最後", () => {
    expect(sortedBy(names, (n) => n, "desc")).toEqual(["零件 10", "零件 2", "零件 1", "", null]);
  });
  it("數字比大小(不是比字);數字字串也一樣", () => {
    expect(sortedBy([9, 100, 20], (n) => n, "asc")).toEqual([9, 20, 100]);
    expect(sortedBy(["9", "100", "20"], (n) => n, "desc")).toEqual(["100", "20", "9"]);
  });
  it("值一樣的維持原本的順序(穩定)", () => {
    const rows = [
      { id: "a", v: 1 },
      { id: "b", v: 1 },
      { id: "c", v: 0 },
    ];
    expect(sortedBy(rows, (r) => r.v, "asc").map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(sortedBy(rows, (r) => r.v, "desc").map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("有檔案(true)與沒有(null):沒有的在最後", () => {
    expect(sortedBy([null, true, null, true], (v) => v, "asc")).toEqual([true, true, null, null]);
    expect(compareForSort(null, null, "asc")).toBe(0);
  });
});
