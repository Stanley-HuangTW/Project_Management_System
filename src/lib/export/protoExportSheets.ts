import type { SheetSpec } from "@/lib/export/budgetWorkbook";
import { argbOf, inclusiveDays, sortByPhase } from "@/lib/export/budgetExportSheets";

/**
 * 樣機計畫的 Excel 兩張表:
 *  - 樣機計畫:每個產品各單位(用途)在各階段要幾台(畫面上樣機計畫那張表);
 *  - 樣機時程:每一台樣機畫甘特圖,底下列它要負責的任務(使用這台樣機的工作項)與時間。版面參考看板的「匯出」甘特圖:
 *    左邊是文字欄位,右邊每一週一欄,任務的起訖週上底色,樣機那一列(摘要)在任務上面、可以用左邊的 1、2 按鈕收合。
 */

export type ProtoMachine = {
  product: string;
  phaseId: string;
  unit: string;
  seq: number;
  label: string;
  items: { id: string; name: string }[];
};

/** 樣機計畫:每個產品一段——各用途一列、各階段的台數、合計、小計;最後是全部產品。 */
export function protoPlanSheet(machines: ProtoMachine[], phases: { id: string; name: string }[], scopeLabel: string): SheetSpec {
  const columns: SheetSpec["columns"] = [
    { header: "產品", width: 26 },
    { header: "用途(單位)", width: 16 },
    ...phases.map((p) => ({ header: p.name, kind: "number" as const, width: 9 })),
    { header: "合計", kind: "number" as const, width: 9 },
  ];
  const rows: SheetSpec["rows"] = [];
  const boldRows: number[] = [];
  const outline: number[] = [];
  const countOf = (list: ProtoMachine[], phaseId: string) => list.filter((m) => m.phaseId === phaseId).length;
  const cells = (list: ProtoMachine[]) => [...phases.map((p) => countOf(list, p.id) || null), list.length || null];

  const products = [...new Set(machines.map((m) => m.product))];
  for (const product of products) {
    const mine = machines.filter((m) => m.product === product);
    // 小計列在上面(群組的上層),各用途在它底下,可以收合。
    boldRows.push(rows.length);
    outline.push(0);
    rows.push([product, "小計", ...cells(mine)]);
    for (const unit of [...new Set(mine.map((m) => m.unit))]) {
      outline.push(1);
      rows.push([product, unit, ...cells(mine.filter((m) => m.unit === unit))]);
    }
  }
  boldRows.push(rows.length);
  outline.push(0);
  rows.push(["全部產品", "合計", ...cells(machines)]);

  return {
    name: "樣機計畫",
    title: `樣機計畫(${scopeLabel})`,
    note: "每一格是台數:某個產品、某個用途單位、某個階段要幾台;台數乘上「樣機 BOM」的單台成本就是那個階段的材料預算。產品那一列可以收合",
    columns,
    rows,
    outline,
    boldRows,
    autoFilter: false,
  };
}

export type ProtoTask = { name: string; assignees: string[]; startDate: string | null; endDate: string | null };
export type ProtoTimelineMachine = {
  phaseName: string;
  phaseId: string;
  phaseColor: string;
  product: string;
  unit: string;
  label: string;
  tasks: ProtoTask[];
};

/** 這個日期那一週的星期一 "YYYY-MM-DD"。 */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const shift = (d.getUTCDay() + 6) % 7; // 週一 = 0
  d.setUTCDate(d.getUTCDate() - shift);
  return d.toISOString().slice(0, 10);
}

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** 最多畫幾週(兩年),再長的時間軸就只畫到這裡,免得檔案太寬。 */
export const MAX_TIMELINE_WEEKS = 104;

/** 樣機時程:每台樣機一列(起訖 = 底下任務的最早 ~ 最晚)加它的任務;右邊每週一欄,起訖的週上底色。 */
export function protoTimelineSheet(
  machines: ProtoTimelineMachine[],
  scopeLabel: string,
  phaseIndex: (id: string) => number | null = () => null
): SheetSpec {
  const ordered = sortByPhase(machines, (m) => phaseIndex(m.phaseId));
  const dated = ordered.flatMap((m) => m.tasks).filter((t) => t.startDate && t.endDate);
  const starts = dated.map((t) => t.startDate as string).sort();
  const ends = dated.map((t) => t.endDate as string).sort();
  const firstWeek = starts.length > 0 ? mondayOf(starts[0]) : null;
  const lastDay = ends.length > 0 ? ends[ends.length - 1] : null;
  const weekCount = firstWeek && lastDay ? Math.min(MAX_TIMELINE_WEEKS, Math.floor((Date.parse(`${lastDay}T00:00:00Z`) - Date.parse(`${firstWeek}T00:00:00Z`)) / (7 * 86400000)) + 1) : 0;
  const weeks = Array.from({ length: weekCount }, (_, i) => addDays(firstWeek as string, i * 7));

  const FIXED = 9;
  const rows: SheetSpec["rows"] = [];
  const outline: number[] = [];
  const boldRows: number[] = [];
  const fills: NonNullable<SheetSpec["fills"]> = [];

  const paint = (rowIndex: number, start: string | null, end: string | null, argb: string | null) => {
    if (!start || !end || !argb) return;
    weeks.forEach((monday, i) => {
      const sunday = addDays(monday, 6);
      if (monday <= end && sunday >= start) fills.push({ row: rowIndex, col: FIXED + i, argb });
    });
  };
  const blank = () => weeks.map(() => null);

  for (const m of ordered) {
    const own = m.tasks.filter((t) => t.startDate && t.endDate);
    const start = own.length > 0 ? own.map((t) => t.startDate as string).sort()[0] : null;
    const end = own.length > 0 ? own.map((t) => t.endDate as string).sort().slice(-1)[0] : null;
    const color = argbOf(m.phaseColor);
    boldRows.push(rows.length);
    outline.push(0);
    paint(rows.length, start, end, color ? lighten(color) : null);
    rows.push([m.phaseName, m.product, m.unit, m.label, `${m.tasks.length} 項任務`, null, start, end, start && end ? inclusiveDays(start, end) : null, ...blank()]);
    for (const t of m.tasks) {
      outline.push(1);
      paint(rows.length, t.startDate, t.endDate, color);
      rows.push([
        m.phaseName,
        m.product,
        m.unit,
        m.label,
        t.name,
        t.assignees.join("、") || null,
        t.startDate,
        t.endDate,
        t.startDate && t.endDate ? inclusiveDays(t.startDate, t.endDate) : null,
        ...blank(),
      ]);
    }
  }

  return {
    name: "樣機時程",
    title: `樣機時程(${scopeLabel})`,
    note: "每台樣機一列(起訖 = 它的任務最早 ~ 最晚,淺色長條),底下是它負責的任務(使用這台樣機的工作項,深色長條);右邊每一週一欄(週一的月/日),樣機那一列可以用左邊的 1、2 按鈕收合",
    columns: [
      { header: "階段", width: 10 },
      { header: "產品", width: 22 },
      { header: "用途", width: 10 },
      { header: "樣機", width: 28 },
      { header: "任務", width: 34 },
      { header: "負責人", width: 14 },
      { header: "開始日", width: 11 },
      { header: "結束日", width: 11 },
      { header: "天數", kind: "number", width: 6, noSum: true },
      ...weeks.map((w) => ({ header: `${w.slice(5, 7)}/${w.slice(8, 10)}`, width: 4 })),
    ],
    rows,
    outline,
    boldRows,
    fills,
  };
}

/** 「FFRRGGBB」調淺一點(跟白色各半)——樣機那一列的摘要長條。 */
export function lighten(argb: string): string {
  const channel = (i: number) => Math.round((parseInt(argb.slice(i, i + 2), 16) + 255) / 2).toString(16).padStart(2, "0").toUpperCase();
  return `FF${channel(2)}${channel(4)}${channel(6)}`;
}
