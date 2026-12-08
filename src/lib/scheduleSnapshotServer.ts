import { prisma } from "@/shared/lib/prisma";
import { getItemDateRange } from "@/lib/gantt";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";

/**
 * 每天替看板留一份時程快照(ScheduleSnapshot),給「時程比較」選任一天用。不在 "use server" 檔案裡:
 * 那裡的匯出都會變成對外的 Server Action,而這些只給伺服器內部(排程心跳、動作)呼叫。
 */

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 台北時間今天的日期,"YYYY-MM-DD"。 */
export function taipeiToday(): string {
  return new Date(Date.now() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

export type SnapshotData = Record<string, [string, string]>;

function sameData(a: unknown, b: SnapshotData): boolean {
  const x = a as SnapshotData;
  const keys = Object.keys(b);
  if (!x || typeof x !== "object" || Object.keys(x).length !== keys.length) return false;
  return keys.every((k) => x[k] && x[k][0] === b[k][0] && x[k][1] === b[k][1]);
}

/**
 * 替一個看板留下今天的快照:每個工作項「自己的開始日 + 天數」算出的起訖(跟建立基準線同一個算法)。
 * 跟最新的一份完全一樣就不存(沒有變動的日子不佔空間);今天已經有一份、內容變了就覆蓋——所以每天最後一次留的就是那天結束時的樣子。
 */
export async function takeScheduleSnapshot(boardId: string, holidays?: Set<string>): Promise<"saved" | "same" | "skipped"> {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: { ganttStartColumnId: true, ganttDurationColumnId: true, ganttDurationMode: true },
  });
  if (!board?.ganttStartColumnId || !board.ganttDurationColumnId) return "skipped";

  const [items, holidaySet] = await Promise.all([
    prisma.item.findMany({ where: { boardId, deletedAt: null }, select: { id: true, cellValues: true } }),
    holidays ?? listHolidays().then(toHolidaySet),
  ]);
  const data: SnapshotData = {};
  for (const item of items) {
    const range = getItemDateRange(item, board.ganttStartColumnId, board.ganttDurationColumnId, board.ganttDurationMode, holidaySet);
    if (range) data[item.id] = [range.start.toISOString().slice(0, 10), range.end.toISOString().slice(0, 10)];
  }

  const day = taipeiToday();
  const latest = await prisma.scheduleSnapshot.findFirst({ where: { boardId }, orderBy: { day: "desc" } });
  if (latest && sameData(latest.data, data)) return "same";
  await prisma.scheduleSnapshot.upsert({
    where: { boardId_day: { boardId, day } },
    create: { boardId, day, data },
    update: { data, takenAt: new Date() },
  });
  return "saved";
}

/** 所有設好甘特圖欄位的看板(不含垃圾桶裡的)各留一份。 */
export async function takeAllScheduleSnapshots(): Promise<{ boards: number; saved: number }> {
  const boards = await prisma.board.findMany({
    where: { deletedAt: null, ganttStartColumnId: { not: null }, ganttDurationColumnId: { not: null } },
    select: { id: true },
  });
  const holidays = toHolidaySet(await listHolidays());
  let saved = 0;
  for (const { id } of boards) {
    try {
      if ((await takeScheduleSnapshot(id, holidays)) === "saved") saved++;
    } catch (err) {
      console.error("schedule snapshot failed for board", id, err);
    }
  }
  return { boards: boards.length, saved };
}
