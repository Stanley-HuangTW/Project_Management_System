import type { GanttDurationMode } from "@prisma/client";
import { countDaysInRange, endFromStartAndDays, toIsoDate } from "@/shared/lib/workday";
import { withWeekday } from "@/shared/lib/weekdayLabel";

/**
 * 甘特圖上拖曳長條(拉長 / 縮短 / 整條搬移)時,長條旁邊即時顯示的調整天數。純函式。
 *
 * 長條跟著滑鼠平滑走,放開時才對齊到日期;這裡用跟放開時同一套的對齊方式算「現在放開會變成怎樣」:
 * 拉長 / 縮短寫「延長 N 天」「縮短 N 天」(N 是天數 / 工作天數的變化,單位跟長條提示一致),整條搬移寫「延後 N 天」「提前 N 天」
 * (N 是開始日移動的日曆天數)。後面接動到的那一端對齊後的日期(月/日)。沒有變動回 null。
 *
 * 另外附上「調整前 → 現在放開會變成」的比較:開始日、結束日(年-月-日(週幾))、天數(工作天模式寫工作天數)。
 */
export type DragRow = { label: string; before: string; after: string; changed: boolean };
export type DragLabel = {
  /** 一行摘要,例如「延長 3 天 · 結束 12/10」(螢幕閱讀器念這個)。 */
  text: string;
  /** 摘要的前半(不含「· 開始 / 結束 月/日」),畫在比較表的標題。 */
  summary: string;
  /** 開始日、結束日、天數:調整前 → 現在放開會變成。 */
  rows: DragRow[];
  /** 標籤放在長條的哪一側:拖開始端放左邊,其餘放右邊。 */
  side: "left" | "right";
};

const full = (d: Date) => withWeekday(toIsoDate(d));

function comparison(
  before: { start: Date; end: Date; days: number },
  after: { start: Date; end: Date; days: number },
  unit: string
): DragRow[] {
  const diff = after.days - before.days;
  return [
    { label: "開始", before: full(before.start), after: full(after.start), changed: toIsoDate(before.start) !== toIsoDate(after.start) },
    { label: "結束", before: full(before.end), after: full(after.end), changed: toIsoDate(before.end) !== toIsoDate(after.end) },
    {
      label: unit,
      before: String(before.days),
      after: diff === 0 ? String(after.days) : `${after.days}(${diff > 0 ? "+" : "-"}${Math.abs(diff)})`,
      changed: diff !== 0,
    },
  ];
}

const md = (d: Date) => toIsoDate(d).slice(5).replace("-", "/");

export function dragLabel(args: {
  edge: "start" | "end" | "move";
  offsetPx: number;
  dayWidth: number;
  originStartIndex: number;
  originEndIndex: number;
  days: Date[];
  rangeStart: Date;
  rangeEnd: Date;
  durationMode: GanttDurationMode;
  holidaySet: Set<string>;
  /** 長條現在的天數(搬移時不變)。 */
  durationDays: number;
}): DragLabel | null {
  const { edge, offsetPx, dayWidth, originStartIndex, originEndIndex, days, rangeStart, rangeEnd, durationMode, holidaySet, durationDays } = args;
  if (Math.abs(offsetPx) <= 3) return null; // 只是點一下,不算拖曳
  const delta = Math.round(offsetPx / dayWidth);

  if (edge === "move") {
    const span = originEndIndex - originStartIndex;
    const newStartIndex = Math.max(0, Math.min(originStartIndex + delta, days.length - 1 - span));
    const shift = newStartIndex - originStartIndex;
    const start = days[newStartIndex];
    if (shift === 0 || !start) return null;
    const newEnd = endFromStartAndDays(start, durationDays, durationMode, holidaySet);
    const summary = `${shift > 0 ? "延後" : "提前"} ${Math.abs(shift)} 天`;
    const unit = durationMode === "BUSINESS" ? "工作天數" : "天數";
    return {
      text: `${summary} · 開始 ${md(start)}`,
      summary,
      rows: comparison({ start: rangeStart, end: rangeEnd, days: durationDays }, { start, end: newEnd, days: durationDays }, unit),
      side: "right",
    };
  }

  const maxIndex = days.length - 1;
  const newIndex =
    edge === "start"
      ? Math.max(0, Math.min(originStartIndex + delta, originEndIndex))
      : Math.min(maxIndex, Math.max(originEndIndex + delta, originStartIndex));
  const originalIndex = edge === "start" ? originStartIndex : originEndIndex;
  const moved = days[newIndex];
  if (newIndex === originalIndex || !moved) return null;
  const newStart = edge === "start" ? moved : rangeStart;
  const newEnd = edge === "end" ? moved : rangeEnd;
  const newDays = countDaysInRange(newStart, newEnd, durationMode, holidaySet) ?? durationDays;
  const diff = newDays - durationDays;
  const unit = durationMode === "BUSINESS" ? "工作天數" : "天數";
  const change = diff > 0 ? `延長 ${diff} 天` : diff < 0 ? `縮短 ${-diff} 天` : `${unit}不變`;
  return {
    text: `${change} · ${edge === "start" ? "開始" : "結束"} ${md(moved)}`,
    summary: change,
    rows: comparison({ start: rangeStart, end: rangeEnd, days: durationDays }, { start: newStart, end: newEnd, days: newDays }, unit),
    side: edge === "start" ? "left" : "right",
  };
}
