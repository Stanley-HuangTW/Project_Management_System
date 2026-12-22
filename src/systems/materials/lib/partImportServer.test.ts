import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parsePartGrid } from "./partImport";
import { buildErrorReport, buildPartTemplate, readPartGrid } from "./partImportServer";

async function xlsxOf(rows: unknown[][], sheetName = "料號"): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  for (const r of rows) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe("readPartGrid", () => {
  it("範本讀得回來,表頭找得到;範例列的廠商欄是說明文字,對不到廠商", async () => {
    const read = await readPartGrid(new Uint8Array(await buildPartTemplate()));
    expect("grid" in read).toBe(true);
    if (!("grid" in read)) return;
    const parsed = parsePartGrid(read.grid, []);
    expect(parsed.fatal).toBeNull();
    expect(parsed.rows.length + parsed.errors.length).toBe(1);
    expect(parsed.errors[0]?.message).toContain("找不到廠商");
  });

  it("公式取算好的結果、數字與日期都讀得到;空白工作表跳過、取第一張有內容的", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("空的");
    const ws = wb.addWorksheet("資料");
    ws.addRow(["料號", "品名", "參考單價"]);
    ws.addRow(["F-1", "含公式", { formula: "10*2", result: 20 }]);
    ws.addRow([{ richText: [{ text: "F-" }, { text: "2" }] }, "富文字料號", 3]);
    const read = await readPartGrid(new Uint8Array(await wb.xlsx.writeBuffer()));
    if (!("grid" in read)) throw new Error("應該讀得到");
    const parsed = parsePartGrid(read.grid, []);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => [r.part.partNo, r.part.refPrice])).toEqual([["F-1", 20], ["F-2", 3]]);
  });

  it("不是 xlsx、空檔、沒有資料都回錯誤訊息,不丟例外", async () => {
    expect(await readPartGrid(new Uint8Array([1, 2, 3]))).toEqual({ error: expect.stringContaining("不是有效的 Excel") });
    const empty = new ExcelJS.Workbook();
    empty.addWorksheet("x");
    expect(await readPartGrid(new Uint8Array(await empty.xlsx.writeBuffer()))).toEqual({ error: "這個檔案裡沒有資料" });
  });

  it("錯誤明細 xlsx:一列一個錯誤,表頭加原因", async () => {
    const report = await buildErrorReport([{ rowNo: 4, partNo: "A-1", name: "x", message: "請填品名" }]);
    const read = await readPartGrid(new Uint8Array(report));
    expect(read).toEqual({ grid: [["列號", "料號", "品名", "原因"], [4, "A-1", "x", "請填品名"]] });
  });

  it("實際用 exceljs 寫出的料號表(中文表頭 + 英文別名)可以整份解析", async () => {
    const bytes = await xlsxOf([
      ["Part No", "Description", "MOQ", "Status"],
      ["G-1", "good", 10, "Active"],
      ["G-2", "gone", "", "inactive"],
    ]);
    const read = await readPartGrid(bytes);
    if (!("grid" in read)) throw new Error("應該讀得到");
    const parsed = parsePartGrid(read.grid, []);
    expect(parsed.rows.map((r) => [r.part.partNo, r.part.moq, r.part.active])).toEqual([["G-1", 10, true], ["G-2", null, false]]);
  });
});
