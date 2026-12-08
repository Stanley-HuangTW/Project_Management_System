import ExcelJS from "exceljs";
import { xlsxProblem } from "@/shared/lib/xlsxGuard";
import { parseExpenseWorkbook, type Grid, type GridCell, type ParsedExpenseExcel } from "@/systems/expense/lib/expenseExcel";

/** 報支單頂多這麼大:一般幾十 KB,超過就不是報支單。 */
export const MAX_EXPENSE_EXCEL_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 2000;
const MAX_COLS = 60;

/** exceljs 的儲存格值(公式、富文字、超連結…)轉成單純的值;公式用算好的結果。 */
function cellValue(v: ExcelJS.CellValue): GridCell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return cellValue(o.result as ExcelJS.CellValue);
    if ("sharedFormula" in o || "formula" in o) return null;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if (typeof o.text === "string") return o.text;
    if ("error" in o) return null;
  }
  return null;
}

/** 讀上傳的 xlsx:先擋壓縮炸彈,再把每張工作表轉成格子表交給純函式解析。回錯誤訊息或解析結果。 */
export async function readExpenseExcel(bytes: Uint8Array): Promise<ParsedExpenseExcel | { error: string }> {
  if (bytes.byteLength > MAX_EXPENSE_EXCEL_BYTES) return { error: "檔案太大了(報支單應該不到 5MB),請確認檔案" };
  const problem = await xlsxProblem(bytes);
  if (problem) return { error: problem };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  } catch {
    return { error: "這不是有效的 Excel 檔案(.xlsx)" };
  }
  const sheets = wb.worksheets.map((ws) => {
    const grid: Grid = [];
    // 只走有內容的列與格:報支單常有上千列預留的空白格式,逐格 getCell 會慢到幾十秒。
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber > MAX_ROWS) return;
      const cells: GridCell[] = [];
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (colNumber > MAX_COLS) return;
        cells[colNumber - 1] = cellValue(cell.value);
      });
      grid[rowNumber - 1] = cells;
    });
    for (let i = 0; i < grid.length; i++) {
      grid[i] ??= [];
      for (let c = 0; c < grid[i].length; c++) grid[i][c] ??= null;
    }
    return { name: ws.name, grid };
  });
  return parseExpenseWorkbook(sheets);
}
