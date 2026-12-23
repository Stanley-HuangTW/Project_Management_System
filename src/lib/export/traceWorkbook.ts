import ExcelJS from "exceljs";
import { addLogoToTitleBand } from "@/shared/lib/xlsxLogo";
import { TRACE_STATUS_LABELS, TRACE_TEXT_FIELDS, type TraceStatusValue, type TraceTextKey } from "@/lib/traceability";

export type TraceExportRow = Record<TraceTextKey, string> & { owner: string; gate: string; status: TraceStatusValue };

const HEADERS = ["#", ...TRACE_TEXT_FIELDS.map((f) => f.label), "負責人", "關卡", "狀態"];
const WIDTHS = [5, 30, 24, 28, 26, 24, 12, 18, 10];
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFB5BCC8" } },
  left: { style: "thin", color: { argb: "FFB5BCC8" } },
  bottom: { style: "thin", color: { argb: "FFB5BCC8" } },
  right: { style: "thin", color: { argb: "FFB5BCC8" } },
};
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

/** DFM / DFR 追溯表:一列一個需求 / 風險,空格標黃(潛在漏項)。 */
export async function buildTraceWorkbook(boardName: string, exportedOn: string, rows: TraceExportRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("追溯表", { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  WIDTHS.forEach((width, i) => (ws.getColumn(i + 1).width = width));

  ws.mergeCells(1, 1, 1, HEADERS.length);
  ws.getCell(1, 1).value = `${boardName} DFM / DFR 追溯表(${exportedOn})`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };

  HEADERS.forEach((label, i) => {
    const cell = ws.getCell(2, i + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = fill("FFE8EEF7");
    cell.border = BORDER;
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  ws.views = [{ state: "frozen", ySplit: 2 }];

  rows.forEach((row, index) => {
    const values = [index + 1, ...TRACE_TEXT_FIELDS.map((f) => row[f.key]), row.owner, row.gate, TRACE_STATUS_LABELS[row.status]];
    values.forEach((value, i) => {
      const cell = ws.getCell(3 + index, i + 1);
      cell.value = value === "" ? null : value;
      cell.border = BORDER;
      cell.alignment = { vertical: "top", wrapText: true };
      if (value === "") cell.fill = fill("FFFFF2CC");
    });
  });

  addLogoToTitleBand(wb, ws, 2);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
