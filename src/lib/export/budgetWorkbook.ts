import { addLogoToTitleBand } from "@/shared/lib/xlsxLogo";
import ExcelJS from "exceljs";

/**
 * 預算頁的「匯出 Excel」:把預算相關的幾張表(階段預算、NRE 報價單、人力表、樣機計畫、樣機 BOM、人力規劃彙總)
 * 依選的範圍(整個專案 / 某個階段)與分頁,放進同一個活頁簿、一張表一個工作表。
 * 這是給人看的報表(金額有小計公式),不是匯入用的檔案;要匯入請用各分頁自己的匯出入。
 */

export type SheetColumn = {
  header: string;
  width?: number;
  /** money:台幣金額(千分位,合計列加總);number:一般數字(千分位、最多兩位小數,合計列加總);text:文字。 */
  kind?: "text" | "money" | "number";
  /** 合計列不加總這一欄(例如天數:加起來沒有意義)。 */
  noSum?: boolean;
};

export type SheetCell = string | number | null;

export type SheetSpec = {
  name: string;
  title: string;
  /** 標題下面的一行說明(灰字),可以沒有。 */
  note?: string;
  columns: SheetColumn[];
  rows: SheetCell[][];
  /** 要不要在最下面放合計列(money / number 欄各自加總)。 */
  totals?: boolean;
  /** 每一列的群組層級(0 = 最上層、1 = 它底下…),照 rows 的順序;有的話表上左邊出現 Excel 的 1、2、3 收合按鈕,摘要列在子項的上面。 */
  outline?: number[];
  /** 要粗體的列(rows 的索引),例如各單位的小計列。 */
  boldRows?: number[];
  /** 要上底色的格子(甘特圖的階段條、里程碑):row 是 rows 的索引、col 是欄的索引(都從 0 起),argb 例如 "FFFDAB3D"。 */
  fills?: { row: number; col: number; argb: string }[];
  /** 預設在表頭加篩選箭頭(每個欄位可以排序、篩選);設成 false 就不加。 */
  autoFilter?: boolean;
};

/** Excel 的群組最多 7 層。 */
export const MAX_OUTLINE_LEVEL = 7;

export type BudgetWorkbookInput = {
  boardName: string;
  scopeLabel: string;
  /** 匯出日期 "YYYY-MM-DD"(台灣時間)。 */
  exportedOn: string;
  sheets: SheetSpec[];
};

const MONEY_FORMAT = "#,##0";
const NUMBER_FORMAT = "#,##0.##";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
const THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFB5BCC8" } },
  bottom: { style: "thin", color: { argb: "FFB5BCC8" } },
};

/** Excel 工作表名稱:最多 31 字,不能有 \ / ? * [ ] :,不能重複。 */
export function sheetNameOf(name: string, used: Set<string>): string {
  const base = (name.replace(/[\\/?*[\]:]/g, "_").trim() || "工作表").slice(0, 31);
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 31 - String(n).length - 1)}_${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export async function buildBudgetWorkbook(input: BudgetWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "工作管理平台";
  wb.created = new Date();
  const used = new Set<string>();

  for (const spec of input.sheets) {
    // 有群組(outline)的表不能用「縮放成一頁寬」:ExcelJS 會把 pageSetUpPr 寫在 outlinePr 前面,
    // 跟 OOXML 規定的順序(outlinePr 在前)相反,Excel 開檔會說「部分內容有問題」並把整張表移掉。改用固定縮放比例。
    const grouped = (spec.outline ?? []).some((level) => level > 0);
    const ws = wb.addWorksheet(sheetNameOf(spec.name, used), {
      pageSetup: grouped
        ? { orientation: "landscape", paperSize: 9, scale: 60 }
        : { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });
    const columns = spec.columns.length;
    spec.columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width ?? (c.kind === "money" || c.kind === "number" ? 16 : 22)));

    if (columns > 1) ws.mergeCells(1, 1, 1, columns);
    const title = ws.getCell(1, 1);
    title.value = `${input.boardName} ${input.scopeLabel} ${spec.title}`;
    title.font = { bold: true, size: 14 };
    addLogoToTitleBand(wb, ws, 4); // 每一頁都重複列印第 1 ~ 4 列(LOGO、標題、表頭)
    const sub = ws.getCell(2, 1);
    sub.value = `匯出日期 ${input.exportedOn}・金額單位:新台幣(元)${spec.note ? `・${spec.note}` : ""}`;
    sub.font = { size: 9, color: { argb: "FF6B7280" } };

    const headerRow = 4;
    const header = ws.getRow(headerRow);
    header.height = 30; // 欄名可以折成兩行,不被切掉
    spec.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true };
      cell.fill = HEADER_FILL;
      cell.border = THIN;
      cell.alignment = { horizontal: c.kind === "money" || c.kind === "number" ? "right" : "left", vertical: "middle", wrapText: true };
    });

    let r = headerRow + 1;
    let maxLevel = 0;
    for (const [index, values] of spec.rows.entries()) {
      const row = ws.getRow(r);
      const level = Math.min(spec.outline?.[index] ?? 0, MAX_OUTLINE_LEVEL);
      if (level > 0) {
        row.outlineLevel = level;
        maxLevel = Math.max(maxLevel, level);
      }
      if (spec.boldRows?.includes(index)) row.font = { bold: true };
      spec.columns.forEach((c, i) => {
        const value = values[i] ?? null;
        const cell = row.getCell(i + 1);
        cell.value = value;
        if (typeof value === "number") cell.numFmt = c.kind === "number" ? NUMBER_FORMAT : MONEY_FORMAT;
        cell.alignment = { vertical: "top", wrapText: c.kind === "text" || c.kind === undefined, horizontal: typeof value === "number" ? "right" : "left" };
      });
      r++;
    }
    for (const fill of spec.fills ?? []) {
      if (fill.row < 0 || fill.row >= spec.rows.length || fill.col < 0 || fill.col >= columns) continue;
      ws.getCell(headerRow + 1 + fill.row, fill.col + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill.argb } };
    }
    const first = headerRow + 1;
    const last = r - 1;

    if (spec.totals && spec.rows.length > 0) {
      const total = ws.getRow(r);
      total.getCell(1).value = "合計";
      spec.columns.forEach((c, i) => {
        if ((c.kind !== "money" && c.kind !== "number") || c.noSum) return;
        const sum = spec.rows.reduce((t, values) => t + (typeof values[i] === "number" ? (values[i] as number) : 0), 0);
        const cell = total.getCell(i + 1);
        cell.value = { formula: `SUM(${columnLetter(i)}${first}:${columnLetter(i)}${last})`, result: sum };
        cell.numFmt = c.kind === "number" ? NUMBER_FORMAT : MONEY_FORMAT;
      });
      total.font = { bold: true };
      for (let c = 1; c <= columns; c++) total.getCell(c).border = { top: { style: "thin" }, bottom: { style: "double" } };
    }
    if (maxLevel > 0) {
      // 摘要列(上層)在子項的上面,收合按鈕才在對的位置;跟樣機 BOM 的匯出一樣。
      ws.properties.outlineProperties = { summaryBelow: false, summaryRight: true };
      ws.properties.outlineLevelRow = maxLevel;
    }
    // 表頭的篩選箭頭:每個欄位可以排序與篩選(預設的排序已經是階段的先後)。合計列不在篩選範圍裡。
    if (spec.autoFilter !== false && spec.rows.length > 0) {
      ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: last, column: columns } };
    }
    if (spec.rows.length === 0) {
      ws.getCell(headerRow + 1, 1).value = "(沒有資料)";
      ws.getCell(headerRow + 1, 1).font = { italic: true, color: { argb: "FF9CA3AF" } };
    }
    ws.views = [{ state: "frozen", ySplit: headerRow }];
  }
  if (input.sheets.length === 0) wb.addWorksheet("沒有可匯出的內容");
  return Buffer.from(await wb.xlsx.writeBuffer());
}
