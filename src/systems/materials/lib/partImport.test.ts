import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS, normalizeHeader, parsePartGrid, planPartImport, updateDataOf, type VendorRef } from "./partImport";

const vendors: VendorRef[] = [
  { id: "v1", name: "台灣電子", code: "V0001", active: true },
  { id: "v2", name: "舊廠商", code: "OLD", active: false },
];

const HEADER = ["料號*", "品名*", "規格", "分類", "單位", "廠商", "製造商", "製造商型號", "參考單價", "幣別", "交期(天)", "MOQ", "備註", "狀態"];

describe("表頭", () => {
  it("正規化:大小寫、空白、括號、必填星號都不影響", () => {
    expect(normalizeHeader("料號*")).toBe("料號");
    expect(normalizeHeader(" Part No. ")).toBe("partno");
    expect(normalizeHeader("交期(天)")).toBe("交期天");
    expect(normalizeHeader("P/N")).toBe("pn");
  });
  it("找不到料號 / 品名欄是致命問題", () => {
    expect(parsePartGrid([["規格", "分類"], ["a", "b"]], vendors).fatal).toMatch(/找不到表頭列/);
    expect(parsePartGrid([], vendors).fatal).toMatch(/找不到表頭列/);
  });
  it("表頭不在第一列也行(上面有標題);欄位順序不拘;認不得的欄位提醒", () => {
    const r = parsePartGrid([["料號清單"], [], ["品名", "料號", "廠商料號"], ["電阻", "R-1", "X"]], vendors);
    expect(r.fatal).toBeNull();
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ rowNo: 4, part: { partNo: "R-1", name: "電阻" } });
    expect(r.ignoredColumns).toEqual(["廠商料號"]);
  });
});

describe("逐列檢查", () => {
  it("整列空白跳過、列號是 Excel 的列號", () => {
    const r = parsePartGrid([HEADER, [], ["A-1", "甲"], ["", "", "", "", "", ""], ["A-2", "乙"]], vendors);
    expect(r.rows.map((x) => x.rowNo)).toEqual([2 + 1, 5]);
    expect(r.errors).toEqual([]);
  });
  it("缺料號 / 缺品名 / 數字不合法:回報該列,其餘照收", () => {
    const r = parsePartGrid(
      [
        HEADER,
        ["", "沒料號"],
        ["B-1", ""],
        ["B-2", "負價", "", "", "", "", "", "", -5],
        ["B-3", "好的", "", "", "", "", "", "", "12.5", "usd", "14", "100"],
      ],
      vendors
    );
    expect(r.errors.map((e) => [e.rowNo, e.message])).toEqual([
      [2, "請填料號"],
      [3, "請填品名"],
      [4, "參考單價必須是 0 以上的數字"],
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].part).toMatchObject({ partNo: "B-3", refPrice: 12.5, currency: "USD", leadTimeDays: 14, moq: 100 });
  });
  it("廠商用名稱或代號(不分大小寫)對;找不到、已停用都是錯誤", () => {
    const r = parsePartGrid(
      [HEADER, ["C-1", "a", "", "", "", "台灣電子"], ["C-2", "b", "", "", "", "v0001"], ["C-3", "c", "", "", "", "不存在"], ["C-4", "d", "", "", "", "舊廠商"]],
      vendors
    );
    expect(r.rows.map((x) => [x.part.partNo, x.part.defaultVendorId])).toEqual([["C-1", "v1"], ["C-2", "v1"]]);
    expect(r.errors.map((e) => e.message)).toEqual([expect.stringContaining("找不到廠商「不存在」"), expect.stringContaining("已停用")]);
  });
  it("狀態:啟用 / 停用 / 空白;看不懂的是錯誤", () => {
    const r = parsePartGrid([HEADER, ["D-1", "a", "", "", "", "", "", "", "", "", "", "", "", "停用"], ["D-2", "b", "", "", "", "", "", "", "", "", "", "", "", ""], ["D-3", "c", "", "", "", "", "", "", "", "", "", "", "", "也許"]], vendors);
    expect(r.rows.map((x) => x.part.active)).toEqual([false, true]);
    expect(r.rows[0].present).toContain("active");
    expect(r.rows[1].present).not.toContain("active");
    expect(r.errors).toHaveLength(1);
  });
  it("檔案內重複的料號(不分大小寫)第二次起算錯誤,指出第一次在哪一列", () => {
    const r = parsePartGrid([HEADER, ["E-1", "a"], ["e-1", "b"], ["E-2", "c"]], vendors);
    expect(r.rows.map((x) => x.part.partNo)).toEqual(["E-1", "E-2"]);
    expect(r.errors).toEqual([{ rowNo: 3, partNo: "e-1", name: "b", message: expect.stringContaining("與第 2 列重複") }]);
  });
  it("數字料號與日期格式的儲存格轉成文字", () => {
    const r = parsePartGrid([HEADER, [100234, "數字料號"]], vendors);
    expect(r.rows[0].part.partNo).toBe("100234");
  });
  it("超過上限:超出的列不處理並回報一次", () => {
    const grid: unknown[][] = [HEADER];
    for (let i = 0; i < MAX_IMPORT_ROWS + 3; i++) grid.push([`P-${i}`, "x"]);
    const r = parsePartGrid(grid, vendors);
    expect(r.rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].message).toContain("上限");
  });
});

describe("planPartImport / updateDataOf", () => {
  const rows = parsePartGrid([HEADER, ["N-1", "新"], ["X-1", "舊料", "", "", "", "", "", "", "9", "", "7"]], vendors).rows;
  const existing = new Map([["X-1", { id: "db1" }]]);
  it("略過模式:已存在的略過、新的新增", () => {
    const p = planPartImport(rows, existing, "skip");
    expect(p.creates.map((r) => r.part.partNo)).toEqual(["N-1"]);
    expect(p.skipped.map((r) => r.part.partNo)).toEqual(["X-1"]);
    expect(p.updates).toEqual([]);
  });
  it("更新模式:已存在的更新,而且只改檔案裡有填的欄位(空白格不覆蓋)", () => {
    const p = planPartImport(rows, existing, "update");
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0].existingId).toBe("db1");
    expect(updateDataOf(p.updates[0].row)).toEqual({ name: "舊料", refPrice: 9, leadTimeDays: 7 });
  });
});
