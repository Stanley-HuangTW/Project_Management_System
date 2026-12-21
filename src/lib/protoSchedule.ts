/**
 * 樣機時程(預算頁「樣機計畫」的第二個子分頁):每台樣機一列(起訖 = 底下任務最早 ~ 最晚),
 * 底下是使用這台樣機的工作項(任務),右邊每一週一欄(週一的日期)。純邏輯;Excel 匯出的「樣機時程」同一份資料。
 */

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

/** 最多畫幾週(兩年),再長的就只畫到這裡。 */
export const MAX_PROTO_WEEKS = 104;

const DAY_MS = 86400000;
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function addIsoDays(iso: string, days: number): string {
  return new Date(toMs(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 這個日期那一週的星期一。 */
export function mondayOfIso(iso: string): string {
  const shift = (new Date(toMs(iso)).getUTCDay() + 6) % 7; // 週一 = 0
  return addIsoDays(iso, -shift);
}

export function inclusiveIsoDays(start: string, end: string): number {
  return Math.round((toMs(end) - toMs(start)) / DAY_MS) + 1;
}

export type TimelineRow = {
  key: string;
  kind: "machine" | "task";
  /** 同一台樣機的列(樣機列與它的任務列)共用,收合用。 */
  machineKey: string;
  phaseName: string;
  phaseColor: string;
  product: string;
  unit: string;
  /** 樣機列是樣機名稱,任務列是工作項名稱。 */
  name: string;
  assignees: string[];
  /** 樣機列:幾項任務。 */
  taskCount: number;
  start: string | null;
  end: string | null;
  days: number | null;
  /** 長條落在第幾週 ~ 第幾週(含兩端,0 起算);沒有日期或超出畫的範圍是 null。 */
  fromWeek: number | null;
  toWeek: number | null;
};

export type TimelineLayout = {
  weeks: string[];
  /** 月份標題:從第幾週起、占幾週(週一落在那個月的算那個月)。 */
  months: { label: string; from: number; span: number }[];
  rows: TimelineRow[];
  /** 時間軸比 MAX_PROTO_WEEKS 長,後面的沒有畫。 */
  truncated: boolean;
  /** 沒有日期、畫不出長條的任務數(工作項沒設開始日 / 工期)。 */
  undated: number;
};

/** machines 已經照階段先後排好;這裡不再排序。 */
export function buildTimelineLayout(machines: ProtoTimelineMachine[]): TimelineLayout {
  const dated = machines.flatMap((m) => m.tasks).filter((t) => t.startDate && t.endDate);
  const starts = dated.map((t) => t.startDate as string).sort();
  const ends = dated.map((t) => t.endDate as string).sort();
  const firstWeek = starts.length > 0 ? mondayOfIso(starts[0]) : null;
  const lastDay = ends.length > 0 ? ends[ends.length - 1] : null;
  const wanted = firstWeek && lastDay ? Math.floor((toMs(lastDay) - toMs(firstWeek)) / (7 * DAY_MS)) + 1 : 0;
  const weekCount = Math.min(MAX_PROTO_WEEKS, wanted);
  const weeks = Array.from({ length: weekCount }, (_, i) => addIsoDays(firstWeek as string, i * 7));

  const months: TimelineLayout["months"] = [];
  weeks.forEach((w, i) => {
    const label = w.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.label === label) last.span++;
    else months.push({ label, from: i, span: 1 });
  });

  const span = (start: string | null, end: string | null): { fromWeek: number | null; toWeek: number | null } => {
    if (!start || !end || weekCount === 0) return { fromWeek: null, toWeek: null };
    const from = Math.floor((toMs(mondayOfIso(start)) - toMs(firstWeek as string)) / (7 * DAY_MS));
    const to = Math.floor((toMs(mondayOfIso(end)) - toMs(firstWeek as string)) / (7 * DAY_MS));
    if (from >= weekCount) return { fromWeek: null, toWeek: null };
    return { fromWeek: Math.max(0, from), toWeek: Math.min(weekCount - 1, to) };
  };

  const rows: TimelineRow[] = [];
  let undated = 0;
  machines.forEach((m, mi) => {
    const machineKey = `${m.phaseId}|${m.product}|${m.unit}|${m.label}|${mi}`;
    const own = m.tasks.filter((t) => t.startDate && t.endDate);
    const start = own.length > 0 ? own.map((t) => t.startDate as string).sort()[0] : null;
    const end = own.length > 0 ? own.map((t) => t.endDate as string).sort().slice(-1)[0] : null;
    rows.push({
      key: machineKey,
      kind: "machine",
      machineKey,
      phaseName: m.phaseName,
      phaseColor: m.phaseColor,
      product: m.product,
      unit: m.unit,
      name: m.label,
      assignees: [],
      taskCount: m.tasks.length,
      start,
      end,
      days: start && end ? inclusiveIsoDays(start, end) : null,
      ...span(start, end),
    });
    m.tasks.forEach((t, ti) => {
      if (!t.startDate || !t.endDate) undated++;
      rows.push({
        key: `${machineKey}#${ti}`,
        kind: "task",
        machineKey,
        phaseName: m.phaseName,
        phaseColor: m.phaseColor,
        product: m.product,
        unit: m.unit,
        name: t.name,
        assignees: t.assignees,
        taskCount: 0,
        start: t.startDate,
        end: t.endDate,
        days: t.startDate && t.endDate ? inclusiveIsoDays(t.startDate, t.endDate) : null,
        ...span(t.startDate, t.endDate),
      });
    });
  });

  return { weeks, months, rows, truncated: wanted > MAX_PROTO_WEEKS, undated };
}
