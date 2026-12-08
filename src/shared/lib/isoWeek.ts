/**
 * ISO 週(週一到週日)的日期計算。純函式,日期一路上都是 "YYYY-MM-DD" 字串,用 UTC 算,
 * 不受時區影響。週報、工時都要用,所以放在共用。
 */

export const DAY_MS = 86_400_000;

export function utc(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * 包含這一天的那個 ISO 週(週一到週日)。
 *
 * 用 UTC 算,因為週報的日期一路上都是 "YYYY-MM-DD" 字串;用本地時間的話,
 * 同一個字串在不同時區會落到不同的週。
 */
export function weekRangeOf(dayIso: string): { weekStart: string; weekEnd: string } {
  const date = utc(dayIso);
  // getUTCDay:週日是 0。往前推到週一,所以週日要退 6 天而不是 0 天。
  const backToMonday = (date.getUTCDay() + 6) % 7;
  const start = new Date(date.getTime() - backToMonday * DAY_MS);
  return { weekStart: iso(start), weekEnd: iso(new Date(start.getTime() + 6 * DAY_MS)) };
}

/** 上一個 ISO 週。週一早上跑的排程要的是這個,不是它自己那一週。 */
export function previousWeekOf(weekStartIso: string): { weekStart: string; weekEnd: string } {
  return weekRangeOf(iso(new Date(utc(weekStartIso).getTime() - 7 * DAY_MS)));
}

/** ISO 週數 —— 週四落在哪一年,那一週就算哪一年的。 */
export function isoWeekLabel(weekStartIso: string): string {
  const thursday = new Date(utc(weekStartIso).getTime() + 3 * DAY_MS);
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const backToMonday = (firstThursday.getUTCDay() + 6) % 7;
  const week1Monday = new Date(firstThursday.getTime() - backToMonday * DAY_MS);
  const weekNumber = Math.round((utc(weekStartIso).getTime() - week1Monday.getTime()) / (7 * DAY_MS)) + 1;
  return `${thursday.getUTCFullYear()} W${String(weekNumber).padStart(2, "0")}`;
}
