import type { CostCategory } from "@prisma/client";
import { CATEGORY_LABELS } from "@/lib/budget";
import { NRE_SECTIONS, WHOLE_PROJECT_LABEL, formatDateRange } from "@/lib/nre";
import type { BomNode } from "@/lib/bom";
import type { SheetSpec } from "@/lib/export/budgetWorkbook";

/**
 * 預算頁匯出 Excel 的各張表(純函式:輸入是畫面載入用的那些資料,輸出是 SheetSpec)。
 * 順序固定:階段預算、NRE 報價單、人力表、樣機計畫、樣機 BOM、人力規劃彙總。
 */

export type BudgetExportPart = "budget" | "nre" | "labourSheet" | "proto" | "bom" | "labourPlan";
export const BUDGET_EXPORT_PARTS: BudgetExportPart[] = ["budget", "nre", "labourSheet", "proto", "bom", "labourPlan"];

export const PART_TITLES: Record<BudgetExportPart, string> = {
  budget: "階段預算",
  nre: "NRE 報價單",
  labourSheet: "人力表",
  proto: "樣機計畫",
  bom: "樣機 BOM",
  labourPlan: "人力規劃彙總",
};

export type BudgetRowInput = {
  phase: string;
  category: CostCategory;
  budget: number;
  nre: number;
  actual: number;
  committed: number;
  remaining: number;
};

/** 階段預算:每個階段、每個有金額的費用類別一列;合計列把每一欄加起來。 */
export function budgetSheet(rows: BudgetRowInput[], scopeLabel: string): SheetSpec {
  return {
    name: PART_TITLES.budget,
    title: `${PART_TITLES.budget}(${scopeLabel})`,
    note: "核准預算、NRE 報價(估算,不等於核准)、已花費、已下單未入帳、剩餘 = 核准 − 已花費 − 已下單",
    columns: [
      { header: "階段", width: 14 },
      { header: "費用類別", width: 16 },
      { header: "核准預算", kind: "money" },
      { header: "NRE 報價(估算)", kind: "money" },
      { header: "已花費", kind: "money" },
      { header: "已下單未入帳", kind: "money" },
      { header: "剩餘", kind: "money" },
    ],
    rows: rows.map((r) => [r.phase, CATEGORY_LABELS[r.category], r.budget, r.nre, r.actual, r.committed, r.remaining]),
    totals: true,
  };
}

export type NreLineInput = {
  phaseId: string | null;
  category: string;
  description: string;
  vendor: string;
  startDate: string | null;
  endDate: string | null;
  basis: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  appliedAmount: number | null;
  subItemName: string;
  subject: string;
};

/** 這個 NRE 類別在報價單上屬於哪一大項(「A 樣機製作」);舊資料的研發人力工時在 D 區。 */
const sectionOfCategory = (category: string): string => {
  const section = NRE_SECTIONS.find((s) => (s.categories as string[]).includes(category));
  return section ? `${section.code} ${section.label.replace(/\s*\(.*\)\s*$/, "")}` : category;
};

export function nreSheet(lines: NreLineInput[], phaseName: (id: string | null) => string, scopeLabel: string): SheetSpec {
  return {
    name: PART_TITLES.nre,
    title: `${PART_TITLES.nre}(${scopeLabel})`,
    note: "核准預算欄:已進 = 已經由預算申請單核准帶入的金額",
    columns: [
      { header: "範圍", width: 14 },
      { header: "大項", width: 18 },
      { header: "會計科目", width: 22 },
      { header: "子項", width: 24 },
      { header: "細項說明", width: 30 },
      { header: "廠商 / 委託單位", width: 18 },
      { header: "時間範圍", width: 26 },
      { header: "估算基礎", width: 22 },
      { header: "數量", kind: "number", width: 10 },
      { header: "單價", kind: "money" },
      { header: "金額", kind: "money" },
      { header: "核准預算", width: 16 },
      { header: "備註", width: 22 },
    ],
    rows: lines.map((l) => [
      phaseName(l.phaseId) || WHOLE_PROJECT_LABEL,
      sectionOfCategory(l.category),
      l.subject || null,
      l.subItemName || null,
      l.description,
      l.vendor || null,
      formatDateRange(l.startDate, l.endDate) || null,
      l.basis || null,
      l.quantity,
      l.unitPrice,
      l.amount,
      l.appliedAmount !== null ? `已進 ${l.appliedAmount.toLocaleString("zh-TW")}` : "未進預算",
      l.note || null,
    ]),
    totals: true,
  };
}

export type LabourPhaseInput = { phaseName: string; byDiscipline: { discipline: string; personMonths: number; amount: number }[] };

/** 人力表:每個階段、每個有人月的單位一列。 */
export function labourSheetSheet(phases: LabourPhaseInput[], unitLabel: (code: string) => string, scopeLabel: string): SheetSpec {
  return {
    name: PART_TITLES.labourSheet,
    title: `${PART_TITLES.labourSheet}(${scopeLabel})`,
    note: "人月與金額依人力表目前的名額、個人月薪(管理者才看得到)或單位標準月薪算;階段的人月是月份重疊天數比例分攤",
    columns: [
      { header: "階段", width: 14 },
      { header: "單位", width: 18 },
      { header: "人月", kind: "number" },
      { header: "金額", kind: "money" },
    ],
    rows: phases.flatMap((p) =>
      p.byDiscipline.filter((d) => d.personMonths > 0 || d.amount > 0).map((d) => [p.phaseName, unitLabel(d.discipline), d.personMonths, d.amount])
    ),
    totals: true,
  };
}

export type ProtoMachineInput = { product: string; phaseId: string; unit: string; seq: number; label: string; items: { name: string }[] };

export function protoSheet(machines: ProtoMachineInput[], phaseName: (id: string) => string, scopeLabel: string): SheetSpec {
  return {
    name: PART_TITLES.proto,
    title: `${PART_TITLES.proto}(${scopeLabel})`,
    note: "樣機計畫排出來的每一台樣機",
    columns: [
      { header: "階段", width: 14 },
      { header: "產品", width: 24 },
      { header: "用途(單位)", width: 16 },
      { header: "第幾台", kind: "number", width: 10 },
      { header: "名稱", width: 30 },
      { header: "使用這台的工作項", width: 40 },
    ],
    rows: machines.map((m) => [phaseName(m.phaseId), m.product, m.unit, m.seq, m.label, m.items.map((i) => i.name).join("、") || null]),
  };
}

export type BomExportInput = { product: string; phaseName: string; unitCostTwd: number; nodes: BomNode[] };

export function bomSheet(boms: BomExportInput[], scopeLabel: string): SheetSpec {
  const rows: SheetSpec["rows"] = [];
  for (const bom of boms) {
    rows.push([bom.phaseName, bom.product, 0, `【單台成本】`, null, null, null, null, null, null, bom.unitCostTwd, null, null]);
    for (const n of bom.nodes) {
      rows.push([bom.phaseName, bom.product, n.depth + 1, n.name, n.vendor || null, n.partNumber || null, n.qty, n.unitPrice, n.currency, n.fxRate, n.extendedTwd, n.deliveryDate ? `${n.deliveryDate} 週` : null, n.note || null]);
    }
  }
  return {
    name: PART_TITLES.bom,
    title: `${PART_TITLES.bom}(${scopeLabel})`,
    note: "BOM LEVEL 0 那一列是這份 BOM 單台成本(台幣);小計 = 單價 × 匯率 × 數量(子集由底下加總),不加總整欄(會重複算子集)",
    columns: [
      { header: "階段", width: 12 },
      { header: "產品", width: 20 },
      { header: "BOM LEVEL", kind: "number", width: 10 },
      { header: "名稱", width: 34 },
      { header: "廠商", width: 16 },
      { header: "型號 / 料號", width: 18 },
      { header: "數量", kind: "number", width: 10 },
      { header: "單價", kind: "number" },
      { header: "幣別", width: 8 },
      { header: "匯率", kind: "number", width: 10 },
      { header: "小計(台幣)", kind: "money" },
      { header: "交期", width: 10 },
      { header: "備註", width: 22 },
    ],
    rows,
  };
}

export type LabourPlanRowInput = { itemName: string; cells: { discipline: string; personMonths: number; amount: number }[]; personMonths: number; amount: number };

export function labourPlanSheet(rows: LabourPlanRowInput[], units: { code: string; label: string }[], scopeLabel: string): SheetSpec {
  const columns: SheetSpec["columns"] = [
    { header: "工作項", width: 34 },
    ...units.flatMap((u) => [{ header: `${u.label} 人月`, kind: "number" as const, width: 12 }, { header: `${u.label} 金額`, kind: "money" as const }]),
    { header: "合計人月", kind: "number" },
    { header: "合計金額", kind: "money" },
  ];
  return {
    name: PART_TITLES.labourPlan,
    title: `${PART_TITLES.labourPlan}(${scopeLabel})`,
    note: "看板工作項上排的各單位人月",
    columns,
    rows: rows.map((r) => [
      r.itemName,
      ...units.flatMap((u) => {
        const cell = r.cells.find((c) => c.discipline === u.code);
        return [cell?.personMonths ?? null, cell?.amount ?? null];
      }),
      r.personMonths,
      r.amount,
    ]),
    totals: true,
  };
}
