import type { CostCategory } from "@prisma/client";
import { CATEGORY_ROWS } from "@/lib/budget";
import { NRE_SECTIONS, WHOLE_PROJECT_LABEL, formatDateRange } from "@/lib/nre";
import type { BomNode } from "@/lib/bom";
import type { SheetSpec } from "@/lib/export/budgetWorkbook";

/**
 * 預算頁匯出 Excel 的各張表(純函式:輸入是畫面載入用的那些資料,輸出是 SheetSpec)。
 * 順序固定:階段預算、預估費用、NRE 報價單、人力表、樣機計畫、樣機 BOM、人力規劃彙總。
 */

export type BudgetExportPart = "budget" | "estimate" | "nre" | "labourSheet" | "proto" | "bom" | "labourPlan";
export const BUDGET_EXPORT_PARTS: BudgetExportPart[] = ["budget", "estimate", "nre", "labourSheet", "proto", "bom", "labourPlan"];

export const PART_TITLES: Record<BudgetExportPart, string> = {
  budget: "階段預算",
  estimate: "預估費用",
  nre: "NRE 報價單",
  labourSheet: "人力表",
  proto: "樣機計畫",
  bom: "樣機 BOM",
  labourPlan: "人力規劃彙總",
};

/**
 * 預設排序:階段照階段的先後(POC → EVT → DVT → PVT → MP,也就是人力表上排的順序),涵蓋整個專案的放最後;
 * 同一個階段裡再照原本的順序。穩定排序,所以同階段的列維持畫面上的先後。
 */
export function sortByPhase<T>(items: T[], phaseIndexOf: (item: T) => number | null): T[] {
  const key = (item: T) => phaseIndexOf(item) ?? Number.MAX_SAFE_INTEGER;
  return items.map((item, i) => ({ item, i })).sort((a, b) => key(a.item) - key(b.item) || a.i - b.i).map((x) => x.item);
}

export type BudgetRowInput = {
  phase: string;
  category: CostCategory;
  budget: number;
  nre: number;
  actual: number;
  committed: number;
  remaining: number;
};

/**
 * 階段預算:三階——(第一階)整個專案、(第二階)各階段 POC / EVT / DVT / PVT…、(第三階)各費用類別(研發人力、A ~ E,D 委外設計與委外認證合一列)。
 * 每個階段、每個類別都列(沒有金額的也列,金額 0),上一階是下面的加總(粗體、可以用左邊的 1、2、3 收合)。
 * 選單一階段時沒有「整個專案」那一階。rows 要給每個階段 × 每個費用類別。
 */
export function budgetSheet(rows: BudgetRowInput[], scopeLabel: string, opts: { phases: string[]; whole: boolean }): SheetSpec {
  const out: SheetSpec["rows"] = [];
  const outline: number[] = [];
  const boldRows: number[] = [];
  const base = opts.whole ? 1 : 0;
  const sum = (list: BudgetRowInput[]) => {
    const budget = list.reduce((t, r) => t + r.budget, 0);
    const nre = list.reduce((t, r) => t + r.nre, 0);
    const actual = list.reduce((t, r) => t + r.actual, 0);
    const committed = list.reduce((t, r) => t + r.committed, 0);
    return { budget, nre, actual, committed, remaining: budget - actual - committed };
  };
  const line = (phase: string, label: string, list: BudgetRowInput[], level: number, bold: boolean) => {
    const v = sum(list);
    if (bold) boldRows.push(out.length);
    outline.push(level);
    out.push([phase, label, v.budget, v.nre, v.actual, v.committed, v.remaining]);
  };
  if (opts.whole) line("整個專案", "全部類別", rows, 0, true);
  for (const phase of opts.phases) {
    const mine = rows.filter((r) => r.phase === phase);
    line(phase, "全部類別", mine, base, true);
    for (const group of CATEGORY_ROWS) {
      line(phase, group.label, mine.filter((r) => group.categories.includes(r.category)), base + 1, false);
    }
  }
  return {
    name: PART_TITLES.budget,
    title: `${PART_TITLES.budget}(${scopeLabel})`,
    note: "三階:整個專案 → 各階段 → 各費用類別(上一階是下面的加總,左邊的 1、2、3 按鈕可以收合)。核准預算、預估費用(NRE 報價加研發人力 / 樣機製作的估算,不等於核准)、已花費、已下單未入帳、剩餘 = 核准 − 已花費 − 已下單",
    columns: [
      { header: "階段", width: 14 },
      { header: "費用類別", width: 18 },
      { header: "核准預算", kind: "money" },
      { header: "預估費用(估算)", kind: "money" },
      { header: "已花費", kind: "money" },
      { header: "已下單未入帳", kind: "money" },
      { header: "剩餘", kind: "money" },
    ],
    rows: out,
    outline,
    boldRows,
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

const sectionIndexOf = (category: string): number => {
  const i = NRE_SECTIONS.findIndex((s) => (s.categories as string[]).includes(category));
  return i < 0 ? NRE_SECTIONS.length : i;
};

export function nreSheet(
  lines: NreLineInput[],
  phaseName: (id: string | null) => string,
  scopeLabel: string,
  /** 階段在人力表上的先後(POC = 0…);沒給就維持原本的順序。 */
  phaseIndex: (id: string | null) => number | null = () => null
): SheetSpec {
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
    // 同一個階段裡照大項 A → E 排,再來維持畫面上的先後。
    rows: sortByPhase(
      [...lines].sort((a, b) => sectionIndexOf(a.category) - sectionIndexOf(b.category)),
      (l) => (l.phaseId === null ? null : phaseIndex(l.phaseId))
    ).map((l) => [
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

/** 兩個 "YYYY-MM-DD" 之間含頭尾共幾天。 */
export function inclusiveDays(start: string, end: string): number {
  const toDay = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
  return toDay(end) - toDay(start) + 1;
}

export type LabourPhaseInput = {
  phaseName: string;
  startDate: string;
  endDate: string;
  byDiscipline: { discipline: string; personMonths: number; amount: number }[];
  /** 看板上對到的那一列現在的天數與跟人力表排的差幾天;沒對到看板的階段是 null。 */
  actualDays: number | null;
  daysVariance: number | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 人力表(階段):每個階段一列——起訖日期、天數、各單位的人月、合計人月與金額,再加上看板現在的天數與差幾天。
 * 跟畫面上的「各單位人月預算」「當初排的 vs 現在要的」同一份計算。
 */
export function labourPhaseSheet(phases: LabourPhaseInput[], units: { code: string; label: string }[], scopeLabel: string): SheetSpec {
  return {
    name: "人力表-階段",
    title: `${PART_TITLES.labourSheet}・各階段時間與人力(${scopeLabel})`,
    note: "人月與金額依人力表目前的名額、個人月薪(管理者才看得到)或單位標準月薪算;階段的人月是月份重疊天數比例分攤",
    columns: [
      { header: "階段", width: 12 },
      { header: "開始日", width: 12 },
      { header: "結束日", width: 12 },
      { header: "天數", kind: "number", width: 8, noSum: true },
      ...units.map((u) => ({ header: `${u.label} 人月`, kind: "number" as const, width: 12 })),
      { header: "合計人月", kind: "number" },
      { header: "合計金額", kind: "money" },
      { header: "看板現在的天數", kind: "number", width: 14, noSum: true },
      { header: "比人力表多(少)幾天", kind: "number", width: 16, noSum: true },
    ],
    rows: phases.map((p) => [
      p.phaseName,
      p.startDate,
      p.endDate,
      inclusiveDays(p.startDate, p.endDate),
      ...units.map((u) => {
        const v = p.byDiscipline.find((d) => d.discipline === u.code)?.personMonths ?? 0;
        return v > 0 ? v : null;
      }),
      round2(p.byDiscipline.reduce((t, d) => t + d.personMonths, 0)),
      p.byDiscipline.reduce((t, d) => t + d.amount, 0),
      p.actualDays,
      p.daysVariance,
    ]),
    totals: true,
  };
}

export type LabourScheduleInput = {
  /** 預算階段(甘特圖上的長條),color 是畫面上那個階段的顏色 "#fdab3d"。 */
  phases: { name: string; startDate: string; endDate: string; color: string }[];
  milestoneTypes: { id: string; name: string }[];
  milestones: { typeId: string; name: string; startDate: string; endDate: string; color: string }[];
};

/** "#fdab3d" → "FFFDAB3D";不是六碼十六進位的回 null。 */
export function argbOf(hex: string): string | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? `FF${m[1].toUpperCase()}` : null;
}

export type LabourSlotInput = { id: string; discipline: string; label: string; func: string; ownerName: string; months: Record<string, number> };

/**
 * 人力表(名額 × 月份):跟畫面上的人力表一樣,每個單位一列小計(粗體、群組的上層),底下是它的名額,逐月填的人月;
 * 最後是每月總人數。只放 months 裡給的月份(單一階段就是那個階段涵蓋的月份)。
 * partial = true(只放一部分月份)時,人月與金額照放進來的月份重算:金額 = 這個名額的月薪 × 人月。
 */
export function labourMatrixSheet(input: {
  months: string[];
  units: { code: string; label: string }[];
  slots: LabourSlotInput[];
  slotTotals: Map<string, { personMonths: number; amount: number }>;
  unitTotals: Map<string, { personMonths: number; amount: number }>;
  partial: boolean;
  scopeLabel: string;
  /** 甘特圖那一塊(階段長條、里程碑),放在最上面;沒給就不放。 */
  schedule?: LabourScheduleInput;
}): SheetSpec {
  const { months, units, slots, slotTotals, unitTotals, partial, scopeLabel, schedule } = input;
  const rows: SheetSpec["rows"] = [];
  const outline: number[] = [];
  const boldRows: number[] = [];
  const fills: NonNullable<SheetSpec["fills"]> = [];
  const FIXED = 4; // 單位、名額、職稱 / 說明、人員 —— 月份欄從第 5 欄開始

  // ---- 時程規劃(跟畫面上人力表最上面的甘特圖一樣):每個階段一列、每個里程碑類型一列,有涵蓋到的月份上色 ----
  if (schedule) {
    const monthsIn = (start: string, end: string) => months.filter((m) => m >= start.slice(0, 7) && m <= end.slice(0, 7));
    for (const p of schedule.phases) {
      const covered = monthsIn(p.startDate, p.endDate);
      const color = argbOf(p.color);
      const row: SheetSpec["rows"][number] = ["預算階段", p.name, `${p.startDate} ~ ${p.endDate}`, `${inclusiveDays(p.startDate, p.endDate)} 天`, ...months.map(() => null), null, null];
      covered.forEach((m, i) => {
        const col = FIXED + months.indexOf(m);
        if (i === 0) row[col] = p.name;
        if (color) fills.push({ row: rows.length, col, argb: color });
      });
      boldRows.push(rows.length);
      outline.push(0);
      rows.push(row);
    }
    for (const type of schedule.milestoneTypes) {
      const mine = schedule.milestones.filter((m) => m.typeId === type.id);
      const row: SheetSpec["rows"][number] = ["里程碑", type.name, null, null, ...months.map(() => null), null, null];
      let any = false;
      for (const ms of mine) {
        const covered = monthsIn(ms.startDate, ms.endDate);
        if (covered.length === 0) continue;
        any = true;
        const color = argbOf(ms.color);
        covered.forEach((m, i) => {
          const col = FIXED + months.indexOf(m);
          if (i === 0) row[col] = row[col] ? `${row[col]}、${ms.name}` : `◆${ms.name}`;
          if (color) fills.push({ row: rows.length, col, argb: color });
        });
      }
      if (!any) continue;
      outline.push(0);
      rows.push(row);
    }
    if (rows.length > 0) {
      // 時程與人力之間隔一列。
      outline.push(0);
      rows.push(["人力設定", "每個名額逐月填投入,1 = 整個月全職", null, null, ...months.map(() => null), null, null]);
      boldRows.push(rows.length - 1);
    }
  }
  const headcount = months.map(() => 0);
  let grandPm = 0;
  let grandAmount = 0;

  for (const unit of units) {
    const mine = slots.filter((s) => s.discipline === unit.code);
    const unitMonthSums = months.map(() => 0);
    const slotRows: SheetSpec["rows"] = [];
    let unitPm = 0;
    let unitAmount = 0;
    for (const slot of mine) {
      const cells = months.map((m) => {
        const v = slot.months[m] ?? 0;
        return v > 0 ? round2(v) : null;
      });
      cells.forEach((v, i) => {
        unitMonthSums[i] += v ?? 0;
        headcount[i] += v ?? 0;
      });
      const total = slotTotals.get(slot.id);
      const shown = round2(cells.reduce<number>((t, v) => t + (v ?? 0), 0));
      // 單一階段只放一部分月份:金額 = 這個名額一個月多少錢 × 放進來的人月。
      const rate = total && total.personMonths > 0 ? total.amount / total.personMonths : 0;
      const amount = partial ? Math.round(rate * shown) : (total?.amount ?? 0);
      const pm = partial ? shown : (total?.personMonths ?? shown);
      unitPm += pm;
      unitAmount += amount;
      slotRows.push([unit.label, slot.label, slot.func || null, slot.ownerName || null, ...cells, pm, amount]);
    }
    if (mine.length === 0) continue;
    if (!partial) {
      const ut = unitTotals.get(unit.code);
      if (ut) {
        unitPm = ut.personMonths;
        unitAmount = ut.amount;
      }
    }
    boldRows.push(rows.length);
    outline.push(0);
    rows.push([unit.label, `${unit.label} 小計`, null, null, ...unitMonthSums.map((v) => (v > 0 ? round2(v) : null)), round2(unitPm), unitAmount]);
    for (const r of slotRows) {
      outline.push(1);
      rows.push(r);
    }
    grandPm += unitPm;
    grandAmount += unitAmount;
  }
  boldRows.push(rows.length);
  outline.push(0);
  rows.push(["全部", "每月總人數", null, null, ...headcount.map((v) => (v > 0 ? round2(v) : null)), round2(grandPm), grandAmount]);

  return {
    name: "人力表-時程與人力",
    title: `${PART_TITLES.labourSheet}・時程與逐月人力(${scopeLabel})`,
    note: partial
      ? "上面是甘特圖的時間範圍(階段長條、里程碑,有顏色的月份);下面每個格子是那個月投入的人月。月份欄位是這個階段涵蓋的月份,人月合計是這些月份的合計(跨階段的月份整月都算進來,跟階段人月照天數比例分攤不同)。單位的列可以收合"
      : "上面是甘特圖的時間範圍(階段長條、里程碑,有顏色的月份);下面每個格子是那個月投入的人月(1 = 整個月全職)。單位的列可以收合",
    columns: [
      { header: "單位", width: 14 },
      { header: "名額", width: 18 },
      { header: "職稱 / 說明", width: 20 },
      { header: "人員", width: 14 },
      ...months.map((m) => ({ header: m, kind: "number" as const, width: 8 })),
      { header: "人月合計", kind: "number" as const, width: 11 },
      { header: "金額", kind: "money" as const },
    ],
    rows,
    outline,
    boldRows,
    fills,
  };
}

export type BomExportInput = { product: string; phaseName: string; unitCostTwd: number; nodes: BomNode[] };

export function bomSheet(boms: BomExportInput[], scopeLabel: string): SheetSpec {
  const rows: SheetSpec["rows"] = [];
  // 階層用 Excel 的「群組」:每份 BOM 一列【單台成本】是最上層(收起來只剩這一列),BOM LEVEL N 在第 N 層,
  // 跟樣機 BOM 的匯出一樣,左邊的 1、2、3… 按鈕可以一次收合 / 展開某一層以下。
  const outline: number[] = [];
  const boldRows: number[] = [];
  for (const bom of boms) {
    boldRows.push(rows.length);
    outline.push(0);
    rows.push([bom.phaseName, bom.product, 0, `【單台成本】`, null, null, null, null, null, null, bom.unitCostTwd, null, null]);
    for (const n of bom.nodes) {
      outline.push(n.depth + 1);
      rows.push([bom.phaseName, bom.product, n.depth + 1, n.name, n.vendor || null, n.partNumber || null, n.qty, n.unitPrice, n.currency, n.fxRate, n.extendedTwd, n.deliveryDate ? `${n.deliveryDate} 週` : null, n.note || null]);
    }
  }
  return {
    name: PART_TITLES.bom,
    title: `${PART_TITLES.bom}(${scopeLabel})`,
    note: "BOM LEVEL 0 那一列是這份 BOM 單台成本(台幣),左邊的 1、2、3… 可以收合;小計 = 單價 × 匯率 × 數量(子集由底下加總),不加總整欄(會重複算子集)",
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
    outline,
    boldRows,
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
