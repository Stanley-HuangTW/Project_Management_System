import ExcelJS from "exceljs";
import { xlsxProblem } from "@/shared/lib/xlsxGuard";
import { MAX_IMPORT_ROWS, type ImportRowError } from "@/systems/materials/lib/partImport";

/** 料號 Excel 頂多這麼大:五千筆也只有一兩 MB。 */
export const MAX_PART_EXCEL_BYTES = 20 * 1024 * 1024;
const MAX_COLS = 40;

/** exceljs 的儲存格值(公式、富文字、超連結…)轉成單純的值;公式用算好的結果。 */
function cellValue(v: ExcelJS.CellValue): string | number | Date | null {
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
  }
  return null;
}

/** 讀上傳的 xlsx 的第一張有內容的工作表成格子表:先擋壓縮炸彈。回錯誤訊息或格子表。 */
export async function readPartGrid(bytes: Uint8Array): Promise<{ grid: unknown[][] } | { error: string }> {
  if (bytes.byteLength > MAX_PART_EXCEL_BYTES) return { error: "檔案太大了(超過 20MB),請確認檔案或分檔匯入" };
  const problem = await xlsxProblem(bytes);
  if (problem) return { error: problem };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  } catch {
    return { error: "這不是有效的 Excel 檔案(.xlsx)" };
  }
  // 多張工作表時取第一張「有東西」的。
  for (const ws of wb.worksheets) {
    const grid: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber > MAX_IMPORT_ROWS + 1100) return;
      const cells: unknown[] = [];
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (colNumber > MAX_COLS) return;
        cells[colNumber - 1] = cellValue(cell.value);
      });
      grid[rowNumber - 1] = cells;
    });
    if (grid.length === 0) continue;
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
    return { grid };
  }
  return { error: "這個檔案裡沒有資料" };
}

const HEADERS = ["料號*", "品名*", "規格", "分類", "單位", "廠商", "製造商", "製造商型號", "參考單價", "幣別", "交期(天)", "MOQ", "備註", "狀態"];

function styled(ws: ExcelJS.Worksheet) {
  const header = ws.getRow(1);
  header.font = { bold: true };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDE9FE" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

/** 匯入範本:一列表頭 + 一列範例(匯入時範例要刪掉或改掉)。 */
export async function buildPartTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("料號");
  ws.addRow(HEADERS);
  ws.addRow(["R-0603-10K", "電阻 10KΩ 1% 0603", "0603 ±1% 1/10W", "被動元件", "pcs", "(填廠商名稱或代號)", "Yageo", "RC0603FR-0710KL", 0.35, "TWD", 14, 5000, "", "啟用"]);
  ws.columns = HEADERS.map((h) => ({ width: Math.max(12, h.length * 3) }));
  styled(ws);
  const notes = wb.addWorksheet("說明");
  for (const line of [
    "第一列是表頭,欄位順序不拘,不需要的欄位可以整欄刪掉;只有「料號」與「品名」一定要有。",
    "料號不分大小寫、不能重複(檔案內重複、或系統已有的,依匯入時選的方式處理)。",
    "廠商請填「廠商」頁已經建立的名稱或代號;對不到的那一列會被擋下來。",
    "幣別:TWD、USD、CNY、EUR、JPY、HKD,空白當 TWD。狀態:啟用 / 停用,空白當啟用。",
    "第二列是範例,匯入前請刪掉或改掉。",
  ]) notes.addRow([line]);
  notes.getColumn(1).width = 100;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** 錯誤明細:每個有問題的列一行(列號、料號、品名、原因),讓人照著回去改原檔。 */
export async function buildErrorReport(errors: ImportRowError[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("錯誤明細");
  ws.addRow(["列號", "料號", "品名", "原因"]);
  for (const e of errors) ws.addRow([e.rowNo, e.partNo, e.name, e.message]);
  ws.columns = [{ width: 8 }, { width: 22 }, { width: 28 }, { width: 70 }];
  styled(ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
