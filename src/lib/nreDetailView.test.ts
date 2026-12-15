import { describe, expect, it } from "vitest";
import { nextNreDetailSort, viewNreDetail, type NreDetailLine } from "./nreDetailView";

const line = (over: Partial<NreDetailLine> & { id: string }): NreDetailLine & { id: string } => ({
  phaseId: "p1",
  description: "",
  vendor: null,
  startDate: null,
  endDate: null,
  basis: null,
  quantity: null,
  unitPrice: null,
  amount: 0,
  appliedAmount: null,
  note: null,
  ...over,
});
const phases: Record<string, { name: string; start?: string }> = {
  p1: { name: "EVT", start: "2027-01-01" },
  p2: { name: "DVT", start: "2027-03-01" },
  none: { name: "整個專案" },
};
const phaseOf = (id: string | null) => phases[id ?? "none"];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

const rows = [
  line({ id: "a", phaseId: "p2", description: "MCU 板 PCBA", vendor: "鴻海", amount: 500, startDate: "2027-03-01", endDate: "2027-03-31" }),
  line({ id: "b", phaseId: "p1", description: "外殼模具", vendor: "和碩", amount: 900, note: "急件" }),
  line({ id: "c", phaseId: null, description: "韌體委外開發", vendor: "鴻海研究院", amount: 100, startDate: "2027-01-10", endDate: "2027-02-10" }),
  line({ id: "d", phaseId: "p1", description: "Mold 修模", vendor: null, amount: 300 }),
];

describe("viewNreDetail: 搜尋", () => {
  it("空白搜尋不篩選;每個詞都要出現(不分大小寫)", () => {
    expect(ids(viewNreDetail(rows, { query: "  ", sort: null }, phaseOf))).toEqual(["a", "b", "c", "d"]);
    expect(ids(viewNreDetail(rows, { query: "mold", sort: null }, phaseOf))).toEqual(["d"]);
    expect(ids(viewNreDetail(rows, { query: "鴻海 韌體", sort: null }, phaseOf))).toEqual(["c"]);
  });
  it("範圍(階段名稱)、委託單位、委託項目、備註、時間範圍都搜得到", () => {
    expect(ids(viewNreDetail(rows, { query: "dvt", sort: null }, phaseOf))).toEqual(["a"]);
    expect(ids(viewNreDetail(rows, { query: "整個專案", sort: null }, phaseOf))).toEqual(["c"]);
    expect(ids(viewNreDetail(rows, { query: "和碩", sort: null }, phaseOf))).toEqual(["b"]);
    expect(ids(viewNreDetail(rows, { query: "急件", sort: null }, phaseOf))).toEqual(["b"]);
    expect(ids(viewNreDetail(rows, { query: "2027-02", sort: null }, phaseOf))).toEqual(["c"]);
  });
  it("沒有符合的就是空清單", () => {
    expect(viewNreDetail(rows, { query: "不存在", sort: null }, phaseOf)).toEqual([]);
  });
});

describe("viewNreDetail: 排序", () => {
  it("範圍:照階段的起始日先後(涵蓋整個專案、沒有起始日的放最後),不是照字母", () => {
    expect(ids(viewNreDetail(rows, { query: "", sort: { key: "phase", dir: "asc" } }, phaseOf))).toEqual(["b", "d", "a", "c"]);
  });
  it("委託單位:空的「—」不管由小到大或由大到小都放最後面", () => {
    expect(ids(viewNreDetail(rows, { query: "", sort: { key: "vendor", dir: "asc" } }, phaseOf)).at(-1)).toBe("d");
    expect(ids(viewNreDetail(rows, { query: "", sort: { key: "vendor", dir: "desc" } }, phaseOf)).at(-1)).toBe("d");
  });
  it("金額照數字大小;沒排序就是原本的順序", () => {
    expect(ids(viewNreDetail(rows, { query: "", sort: { key: "amount", dir: "desc" } }, phaseOf))).toEqual(["b", "a", "d", "c"]);
    expect(ids(viewNreDetail(rows, { query: "", sort: null }, phaseOf))).toEqual(["a", "b", "c", "d"]);
  });
  it("時間範圍照開始日;沒有時間範圍的放最後", () => {
    expect(ids(viewNreDetail(rows, { query: "", sort: { key: "range", dir: "asc" } }, phaseOf))).toEqual(["c", "a", "b", "d"]);
  });
  it("搜尋後再排序;不改動傳進來的陣列", () => {
    const copy = [...rows];
    expect(ids(viewNreDetail(rows, { query: "鴻海", sort: { key: "amount", dir: "asc" } }, phaseOf))).toEqual(["c", "a"]);
    expect(rows).toEqual(copy);
  });
});

describe("nextNreDetailSort", () => {
  it("由小到大 → 由大到小 → 取消;換欄從由小到大開始", () => {
    const s1 = nextNreDetailSort(null, "vendor");
    expect(s1).toEqual({ key: "vendor", dir: "asc" });
    const s2 = nextNreDetailSort(s1, "vendor");
    expect(s2).toEqual({ key: "vendor", dir: "desc" });
    expect(nextNreDetailSort(s2, "vendor")).toBeNull();
    expect(nextNreDetailSort(s2, "amount")).toEqual({ key: "amount", dir: "asc" });
  });
});
