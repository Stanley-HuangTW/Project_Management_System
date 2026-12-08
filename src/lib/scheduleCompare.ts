import type { GanttDurationMode } from "@prisma/client";
import type { ItemData } from "@/shared/types/board";
import { getItemDateRange } from "@/lib/gantt";

/**
 * 時程比較:兩個時間點的甘特圖(兩版基準線,或基準線對「目前」)逐項比對,列出日期有變動的工作項。
 * 純函式:兩邊的日期都由呼叫端準備好(基準線來自資料庫,目前來自畫面上的項目)。
 * 只比開始日與完成日——天數是這兩個日期推出來的,不另外比(工作天 / 日曆天的算法不同,會比出假的差異)。
 */

/** 一個工作項在某個時間點的起訖(YYYY-MM-DD)。 */
export type ScheduleSnap = { start: string | null; end: string | null };

export type CompareItem = { id: string; name: string; wbs: string; group: string };

/**
 * later 完成日延後、earlier 完成日提前、changed 完成日沒變但開始日變了、
 * added 原本沒有日期、現在有,removed 原本有日期、現在沒有。
 */
export type CompareKind = "later" | "earlier" | "changed" | "added" | "removed";

export type CompareRow = {
  item: CompareItem;
  a: { start: string; end: string } | null;
  b: { start: string; end: string } | null;
  /** 日曆天;正數 = 比較晚。有一邊沒有日期就是 null。 */
  startDelta: number | null;
  endDelta: number | null;
  /** 工期(起訖之間的日曆天數,含頭尾)變了幾天;有一邊沒有日期是 null。 */
  spanDelta: number | null;
  kind: CompareKind;
};

export type CompareSummary = {
  total: number;
  changed: number;
  unchanged: number;
  byKind: Record<CompareKind, number>;
};

const DAY_MS = 86_400_000;

function datesOf(s: ScheduleSnap | undefined): { start: string; end: string } | null {
  return s && s.start && s.end ? { start: s.start, end: s.end } : null;
}

function dayDiff(from: string, to: string): number | null {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / DAY_MS);
}

/**
 * 比 A、B 兩個時間點。items 的順序就是輸出的順序。兩邊都沒有日期的項目不列;起訖都一樣的算沒變動,
 * 不出現在 rows,只計入 summary.unchanged。
 */
export function compareSchedules(
  items: CompareItem[],
  a: Map<string, ScheduleSnap>,
  b: Map<string, ScheduleSnap>
): { rows: CompareRow[]; summary: CompareSummary } {
  const rows: CompareRow[] = [];
  const byKind: Record<CompareKind, number> = { later: 0, earlier: 0, changed: 0, added: 0, removed: 0 };
  let unchanged = 0;

  for (const item of items) {
    const sa = datesOf(a.get(item.id));
    const sb = datesOf(b.get(item.id));
    if (!sa && !sb) continue;

    let kind: CompareKind;
    let startDelta: number | null = null;
    let endDelta: number | null = null;
    let spanDelta: number | null = null;
    if (sa && sb) {
      startDelta = dayDiff(sa.start, sb.start);
      endDelta = dayDiff(sa.end, sb.end);
      if (startDelta === 0 && endDelta === 0) {
        unchanged++;
        continue;
      }
      spanDelta = startDelta !== null && endDelta !== null ? endDelta - startDelta : null;
      kind = (endDelta ?? 0) > 0 ? "later" : (endDelta ?? 0) < 0 ? "earlier" : "changed";
    } else {
      kind = sb ? "added" : "removed";
    }
    byKind[kind]++;
    rows.push({ item, a: sa, b: sb, startDelta, endDelta, spanDelta, kind });
  }

  const changed = rows.length;
  return { rows, summary: { total: changed + unchanged, changed, unchanged, byKind } };
}

/** "延後 3 天" / "提前 2 天" / "沒變";null 是沒有可比的日期。 */
export function describeDelta(delta: number | null): string {
  if (delta === null) return "—";
  if (delta === 0) return "沒變";
  return delta > 0 ? `延後 ${delta} 天` : `提前 ${Math.abs(delta)} 天`;
}

/** WBS 代號依數字大小排(1.10 排在 1.9 後面),不是字串順序。 */
export function compareWbs(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/**
 * 看板「目前」這一版:算法跟建立基準線時一樣——只看工作項自己填的開始日 + 天數,不用子項目推出來的範圍。
 * (有子項目的摘要項目通常沒有自己的日期,基準線裡也沒有它;拿甘特圖上推出來的長條去比,每一個摘要都會變成「新排入」。)
 */
export function currentSnapshots(
  items: Pick<ItemData, "id" | "cellValues">[],
  startColumnId: string,
  durationColumnId: string,
  mode: GanttDurationMode,
  holidays: Set<string>
): Map<string, ScheduleSnap> {
  const map = new Map<string, ScheduleSnap>();
  for (const item of items) {
    const range = getItemDateRange(item, startColumnId, durationColumnId, mode, holidays);
    if (range) map.set(item.id, { start: range.start.toISOString().slice(0, 10), end: range.end.toISOString().slice(0, 10) });
  }
  return map;
}

function isoDayDiff(fromIso: string, toIso: string): number {
  return Math.round((new Date(`${toIso}T00:00:00Z`).getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / 86_400_000);
}

function shiftLabel(n: number): string {
  return n === 0 ? "不變" : n > 0 ? `延後 ${n} 天` : `提前 ${-n} 天`;
}

/** 疊圖上虛線(舊)的提示文字:舊的起訖,以及目前的開始 / 結束跟舊的差幾天。 */
export function describeOverlayShift(label: string, old: { start: string; end: string }, now: ScheduleSnap | undefined): string {
  const head = `${label}:${old.start} ~ ${old.end}`;
  if (!now?.start || !now.end) return `${head}(目前沒有日期)`;
  return `${head}\n目前:${now.start} ~ ${now.end}\n開始 ${shiftLabel(isoDayDiff(old.start, now.start))}、結束 ${shiftLabel(isoDayDiff(old.end, now.end))}`;
}
