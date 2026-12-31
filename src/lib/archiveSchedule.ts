/**
 * 定期封存備份的排程:從起算日開始,每 N 週 / 月 / 年一次。時間一律是台北時間。
 * 純函式,伺服器的排程心跳與設定頁的「下一次」共用。
 */

export type ArchiveUnit = "WEEK" | "MONTH" | "YEAR";

export const ARCHIVE_UNIT_LABELS: Record<ArchiveUnit, string> = { WEEK: "週", MONTH: "個月", YEAR: "年" };

export const ARCHIVE_MAX_EVERY = 120;

export type ArchiveSchedule = {
  enabled: boolean;
  every: number;
  unit: ArchiveUnit;
  /** 起算日 "YYYY-MM-DD":第一次就在這一天。 */
  startDate: string | null;
  hour: number;
  minute: number;
};

export function archiveUnitOf(value: string): ArchiveUnit {
  return value === "WEEK" || value === "YEAR" ? value : "MONTH";
}

export function isArchiveDate(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** 第 n 次(0 起)是哪一天。按月 / 年時,那個月沒有同一天就用月底(1/31 → 2/28),之後的月份仍回到 31。 */
export function occurrenceDate(startDate: string, unit: ArchiveUnit, every: number, n: number): string {
  const [y, m, d] = startDate.split("-").map(Number);
  if (unit === "WEEK") return new Date(Date.UTC(y, m - 1, d + 7 * every * n)).toISOString().slice(0, 10);
  const month = m - 1 + (unit === "YEAR" ? 12 : 1) * every * n;
  const lastDay = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, month, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

function scan(s: ArchiveSchedule, now: string): { latest: string | null; next: string | null } {
  if (!s.startDate || !isArchiveDate(s.startDate) || s.every < 1) return { latest: null, next: null };
  const time = `${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}`;
  const nowMinute = now.slice(0, 16);
  let latest: string | null = null;
  for (let n = 0; ; n++) {
    const date = occurrenceDate(s.startDate, s.unit, s.every, n);
    if (`${date} ${time}` > nowMinute) return { latest, next: `${date} ${time}` };
    latest = date;
  }
}

/** 到 now(台北 "YYYY-MM-DD HH:mm…")為止,最近一次該做的那一天;還沒到第一次回 null。 */
export function latestOccurrence(s: ArchiveSchedule, now: string): string | null {
  return scan(s, now).latest;
}

/** 下一次的時間 "YYYY-MM-DD HH:mm"(晚於 now 的第一次)。 */
export function nextOccurrence(s: ArchiveSchedule, now: string): string | null {
  return scan(s, now).next;
}

/** 現在該不該做:最近一次該做的日子,還沒有做過。回傳那一天,不用做回 null。 */
export function dueOccurrence(s: ArchiveSchedule, now: string, lastRunDate: string | null): string | null {
  if (!s.enabled) return null;
  const latest = latestOccurrence(s, now);
  return latest && (!lastRunDate || lastRunDate < latest) ? latest : null;
}
