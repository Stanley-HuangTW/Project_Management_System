import ExcelJS from "exceljs";
import { addLogoToTitleBand } from "@/shared/lib/xlsxLogo";
import { EXPENSE_STATUS_LABELS, signerWithVia, type ExpenseRequestStatus } from "@/systems/expense/lib/expense";
import { budgetLinesTotal, lineDelta, type BudgetLine } from "@/systems/expense/lib/expenseBudget";
import type { SignEventDto } from "@/systems/expense/lib/expenseSignLog";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";

/**
 * 專案預算申請單的「匯出 Excel」:一張單一個檔案、一個工作表,橫向 A4 一頁寬,印出來請主管紙筆簽核。
 * 上面是單號 / 專案 / 申請人 / 說明 / 狀態,中間是明細(階段分組、金額、已核准、這次增減與合計公式),
 * 下面是簽核欄(每一關:簽核人、系統上的簽核狀態,以及留白的簽名、日期欄)。
 */

export type BudgetWorkbookStep = {
  order: number;
  label: string;
  kindLabel: string;
  approverNames: string[];
  decision: "APPROVED" | "REJECTED" | null;
  decidedByName: string | null;
  decidedAt: string | null;
  /** 代理人代簽時代理人的名字。 */
  viaName?: string | null;
  comment: string;
};

export type ExpenseBudgetWorkbookInput = {
  numberLabel: string;
  boardName: string;
  applicantName: string | null;
  status: ExpenseRequestStatus;
  note: string;
  submittedAt: string;
  lines: BudgetLine[];
  steps: BudgetWorkbookStep[];
  /** 簽核歷程(退回、重送的過程);沒有就不印這一段。 */
  history?: SignEventDto[];
  /** 匯出日期 "YYYY-MM-DD"(台灣時間)。 */
  exportedOn: string;
};

const SOURCE_LABELS: Record<BudgetLine["source"], string> = { NRE: "NRE 報價單", LABOUR: "人力表", MATERIAL: "樣機 BOM", MANUAL: "手動設定", ADDITION: "追加" };
const MONEY = "#,##0";
const SIGNED_MONEY = "+#,##0;-#,##0;0";
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
const PHASE_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F6F8" } };
const THIN = { style: "thin", color: { argb: "FF9CA3AF" } } as const;
const BOX: Partial<ExcelJS.Borders> = { top: THIN, bottom: THIN, left: THIN, right: THIN };

const minutes = (iso: string) => taipeiDateTime(iso).slice(0, 16);

/** 簽核關卡在系統上的狀態文字,例如「陳總經理 核准 2026-12-17 10:30」、「等 吳PMD」。 */
export function stepStatusText(s: Pick<BudgetWorkbookStep, "decision" | "decidedByName" | "decidedAt" | "approverNames" | "viaName">): string {
  if (!s.decision) return `等 ${s.approverNames.join("、") || "—"}`;
  return `${signerWithVia(s.decidedByName, s.viaName)} ${s.decision === "APPROVED" ? "核准" : "退回"}${s.decidedAt ? ` ${minutes(s.decidedAt)}` : ""}`;
}

export async function buildExpenseBudgetWorkbook(input: ExpenseBudgetWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "工作管理平台";
  wb.created = new Date();
  const ws = wb.addWorksheet(`${input.numberLabel} 預算申請單`.slice(0, 31), {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } },
  });
  // 欄:類別 | 說明(含子項、會計科目) | 來源 | 金額 | 已核准 | 這次增減
  const widths = [18, 58, 12, 16, 16, 16];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const cols = widths.length;

  let r = 1;
  ws.mergeCells(r, 1, r, cols);
  const title = ws.getCell(r, 1);
  title.value = `專案預算申請單 ${input.numberLabel}`;
  title.font = { bold: true, size: 16 };
  addLogoToTitleBand(wb, ws);
  r += 2;

  const info: [string, string][] = [
    ["專案", input.boardName],
    ["申請人", input.applicantName ?? "—"],
    ["申請日期", minutes(input.submittedAt)],
    ["狀態", EXPENSE_STATUS_LABELS[input.status]],
  ];
  for (const [label, value] of info) {
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 1).font = { bold: true };
    ws.mergeCells(r, 2, r, cols);
    ws.getCell(r, 2).value = value;
    r++;
  }
  ws.getCell(r, 1).value = "說明";
  ws.getCell(r, 1).font = { bold: true };
  ws.getCell(r, 1).alignment = { vertical: "top" };
  ws.mergeCells(r, 2, r, cols);
  ws.getCell(r, 2).value = input.note.trim() || "—";
  ws.getCell(r, 2).alignment = { vertical: "top", wrapText: true };
  if (input.note.trim()) ws.getRow(r).height = Math.min(120, 16 * Math.max(1, Math.ceil(input.note.length / 60) + (input.note.match(/\n/g)?.length ?? 0)));
  r += 2;

  // 明細
  const header = ws.getRow(r);
  ["類別", "說明", "來源", "金額", "已核准", "這次增減"].forEach((h, i) => {
    const cell = header.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = BOX;
    cell.alignment = { horizontal: i >= 3 ? "right" : "left", vertical: "middle" };
  });
  r++;
  const firstDataRow = r;

  const phases: { phaseId: string; name: string; rows: BudgetLine[] }[] = [];
  for (const l of input.lines) {
    let g = phases.find((p) => p.phaseId === l.phaseId);
    if (!g) phases.push((g = { phaseId: l.phaseId, name: l.phaseName, rows: [] }));
    g.rows.push(l);
  }
  const deltaCells: string[] = [];
  for (const g of phases) {
    ws.mergeCells(r, 1, r, cols);
    const pc = ws.getCell(r, 1);
    pc.value = g.name;
    pc.font = { bold: true };
    pc.fill = PHASE_FILL;
    pc.border = BOX;
    r++;
    for (const l of g.rows) {
      const row = ws.getRow(r);
      const appended = l.source === "ADDITION" ? `\n原因:${l.reason}\n原核准 ${(l.cellBefore ?? 0).toLocaleString("zh-TW")} → 追加後 ${((l.cellBefore ?? 0) + l.amount).toLocaleString("zh-TW")}` : "";
      const text = [l.description, l.vendor ? `(${l.vendor})` : "", [l.subItemName, l.subject].filter(Boolean).length ? `\n${[l.subItemName, l.subject].filter(Boolean).join(" · ")}` : "", appended].join("");
      row.getCell(1).value = l.label;
      row.getCell(2).value = text;
      row.getCell(3).value = SOURCE_LABELS[l.source];
      row.getCell(4).value = l.amount;
      row.getCell(5).value = l.previous;
      row.getCell(6).value = { formula: `D${r}-E${r}`, result: lineDelta(l) };
      deltaCells.push(`F${r}`);
      row.getCell(4).numFmt = MONEY;
      row.getCell(5).numFmt = MONEY;
      row.getCell(6).numFmt = SIGNED_MONEY;
      for (let c = 1; c <= cols; c++) {
        const cell = row.getCell(c);
        cell.border = BOX;
        cell.alignment = { vertical: "top", wrapText: c <= 3, horizontal: c >= 4 ? "right" : "left" };
      }
      r++;
      // 人力那一列底下:這個階段各單位的人月與費用(只是說明,金額已經含在上一列,不重複加總)。
      for (const d of l.details ?? []) {
        const dr = ws.getRow(r);
        dr.getCell(2).value = `    ${d.label}  ${d.personMonths.toLocaleString("zh-TW")} 人月・${d.amount.toLocaleString("zh-TW")} 元`;
        for (let c = 1; c <= cols; c++) {
          dr.getCell(c).border = BOX;
          dr.getCell(c).font = { size: 9, color: { argb: "FF6B7280" } };
        }
        r++;
      }
    }
  }
  if (input.lines.length === 0) {
    ws.mergeCells(r, 1, r, cols);
    ws.getCell(r, 1).value = "(沒有明細)";
    ws.getCell(r, 1).font = { italic: true, color: { argb: "FF9CA3AF" } };
    r++;
  }
  // 合計(這次帶入核准預算的增減)
  const total = ws.getRow(r);
  ws.mergeCells(r, 1, r, 3);
  total.getCell(1).value = "合計(這次帶入核准預算的增減,新台幣元)";
  total.getCell(4).value = { formula: `SUM(D${firstDataRow}:D${r - 1})`, result: input.lines.reduce((t, l) => t + l.amount, 0) };
  total.getCell(5).value = { formula: `SUM(E${firstDataRow}:E${r - 1})`, result: input.lines.reduce((t, l) => t + l.previous, 0) };
  total.getCell(6).value = deltaCells.length ? { formula: `SUM(${deltaCells.join(",")})`, result: budgetLinesTotal(input.lines) } : 0;
  total.getCell(4).numFmt = MONEY;
  total.getCell(5).numFmt = MONEY;
  total.getCell(6).numFmt = SIGNED_MONEY;
  total.font = { bold: true };
  for (let c = 1; c <= cols; c++) {
    total.getCell(c).border = { top: { style: "thin" }, bottom: { style: "double" } };
    if (c >= 4) total.getCell(c).alignment = { horizontal: "right" };
  }
  r += 2;

  // 簽核欄:每一關一列,簽名與日期留白給紙筆簽。
  ws.getCell(r, 1).value = "簽核";
  ws.getCell(r, 1).font = { bold: true, size: 12 };
  r++;
  const sh = ws.getRow(r);
  ws.mergeCells(r, 2, r, 3);
  ws.mergeCells(r, 4, r, 5);
  [[1, "關卡"], [2, "簽核人 / 系統上的狀態"], [4, "簽名"], [6, "日期"]].forEach(([c, h]) => {
    const cell = sh.getCell(c as number);
    cell.value = h as string;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
  });
  for (let c = 1; c <= cols; c++) sh.getCell(c).border = BOX;
  r++;
  for (const s of input.steps) {
    const row = ws.getRow(r);
    ws.mergeCells(r, 2, r, 3);
    ws.mergeCells(r, 4, r, 5);
    row.getCell(1).value = `${s.order}. ${s.label || s.kindLabel}`;
    row.getCell(2).value = `${s.approverNames.join("、") || "—"}\n${stepStatusText(s)}${s.comment ? `\n意見:${s.comment}` : ""}`;
    for (let c = 1; c <= cols; c++) {
      row.getCell(c).border = BOX;
      row.getCell(c).alignment = { vertical: "top", wrapText: true };
    }
    row.height = 44;
    r++;
  }
  // 簽核歷程:每一步一列,重新送出的把改了什麼列出來。
  if (input.history?.length) {
    r++;
    ws.getCell(r, 1).value = "簽核歷程";
    ws.getCell(r, 1).font = { bold: true, size: 12 };
    r++;
    for (const h of input.history) {
      const row = ws.getRow(r);
      ws.mergeCells(r, 2, r, cols);
      const lines = [`${h.title} · ${signerWithVia(h.actorName, h.viaName)}`, ...(h.note ? [`備註:${h.note}`] : []), ...(h.changes ?? []).map((c) => `・${c}`)];
      row.getCell(1).value = minutes(h.at);
      row.getCell(2).value = lines.join("\n");
      for (let c = 1; c <= cols; c++) {
        row.getCell(c).border = BOX;
        row.getCell(c).alignment = { vertical: "top", wrapText: true };
      }
      row.height = Math.min(300, 16 * Math.max(1, lines.reduce((t, x) => t + Math.ceil(x.length / 70), 0)));
      r++;
    }
  }
  r++;
  ws.mergeCells(r, 1, r, cols);
  ws.getCell(r, 1).value = `匯出日期 ${input.exportedOn}・金額單位:新台幣(元)・「已核准」是之前已帶入專案預算的金額,「這次增減」= 金額 − 已核准${input.lines.some((l) => l.source === "ADDITION") ? "・「追加」列的金額是要增加的部分" : ""}`;
  ws.getCell(r, 1).font = { size: 9, color: { argb: "FF6B7280" } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
