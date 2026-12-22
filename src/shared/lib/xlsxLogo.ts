import { createHash } from "node:crypto";
import type ExcelJS from "exceljs";
import { LOGO_ASPECT, LOGO_PNG_BASE64, PREVIOUS_LOGO_SHA256 } from "@/shared/lib/xlsxLogoData";

/**
 * Excel 匯出的 LOGO:放在每份報表的左上方。三個系統的匯出共用。
 * 兩種放法(看那張表的 A1 能不能動):
 *  - addLogoToTitleBand:A1 是標題的報表——第 1 列拉高,LOGO 浮在左邊,標題縮排讓出位置;其他列的位置都不動(公式、匯入解析不受影響)。
 *  - addLogoWithReservedRows:A1 起就是資料的表(匯入匯出用的樣機 BOM、樣機計畫…)——表的內容整個往下排 LOGO_ROWS 列,LOGO 放在上面空出來的列;
 *    讀回來的程式是逐列掃描認內容的,所以多幾列空白不影響。
 */

/** LOGO 在 Excel 裡的大小(像素):高 36,寬照原圖比例。 */
export const LOGO_HEIGHT_PX = 36;
export const LOGO_WIDTH_PX = Math.round(LOGO_HEIGHT_PX * LOGO_ASPECT);

/** 空出來給 LOGO 的列數(預設列高 15pt ≈ 20px,3 列 = 60px,放得下 36px 高的 LOGO 與上下留白)。 */
export const LOGO_ROWS = 3;

/** 標題縮排:Excel 一個縮排單位約 12.5px(實際用 Excel 量過),LOGO 寬 234px,再多留兩格空白(列印版面上一格會幾乎貼著)。 */
const TITLE_INDENT = Math.ceil(LOGO_WIDTH_PX / 12.5) + 2;
/** 第 1 列的列高(pt):比 LOGO 高一點,標題垂直置中。 */
const TITLE_BAND_HEIGHT_PT = 34;

const imageIds = new WeakMap<ExcelJS.Workbook, number>();

function logoId(wb: ExcelJS.Workbook): number {
  let id = imageIds.get(wb);
  if (id === undefined) {
    id = wb.addImage({ base64: LOGO_PNG_BASE64, extension: "png" });
    imageIds.set(wb, id);
  }
  return id;
}

function place(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, rowOffset: number) {
  ws.addImage(logoId(wb), { tl: { col: 0.08, row: rowOffset }, ext: { width: LOGO_WIDTH_PX, height: LOGO_HEIGHT_PX }, editAs: "oneCell" });
}

/**
 * 列印設定:每一頁的頁尾有「第 X 頁 / 共 Y 頁」(左邊工作表名稱、右邊列印日期),最上面的 repeatRows 列每一頁都重複列印——
 * LOGO 放在那幾列裡,所以每一頁都有 LOGO(Excel 的頁首圖片 exceljs 不支援,用「列印標題列」達到同樣效果)。
 */
export function applyPrintLayout(ws: ExcelJS.Worksheet, repeatRows: number): void {
  ws.headerFooter.oddFooter = "&L&A&C第 &P 頁 / 共 &N 頁&R&D";
  ws.pageSetup.printTitlesRow = `1:${repeatRows}`;
}

/**
 * A1 是標題的表:第 1 列拉高、LOGO 放左上、標題往右縮排(合併的標題儲存格也一樣)。其他列不動。
 * repeatRows:每一頁重複列印最上面幾列(預設只有放 LOGO 的第 1 列;有表頭列的表帶表頭是第幾列)。
 */
export function addLogoToTitleBand(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, repeatRows = 1): void {
  ws.getRow(1).height = TITLE_BAND_HEIGHT_PT;
  const title = ws.getCell(1, 1);
  title.alignment = { ...(title.alignment ?? {}), vertical: "middle", horizontal: "left", indent: TITLE_INDENT };
  place(wb, ws, 0.2);
  applyPrintLayout(ws, repeatRows);
}

/** 表的內容已經往下排 LOGO_ROWS 列:LOGO 放在最上面空出來的列。 */
export function addLogoWithReservedRows(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): void {
  place(wb, ws, 0.3);
  applyPrintLayout(ws, LOGO_ROWS);
}

const logoBytes = Buffer.from(LOGO_PNG_BASE64, "base64");

/** 匯入時認得這張是我們自己放的 LOGO(圖片位元組完全一樣,包含換 LOGO 前的舊圖)——不是使用者的資料,不能算進「沒對到格子的圖片」。 */
export function isLogoPicture(bytes: Buffer): boolean {
  return bytes.equals(logoBytes) || PREVIOUS_LOGO_SHA256.includes(createHash("sha256").update(bytes).digest("hex"));
}
