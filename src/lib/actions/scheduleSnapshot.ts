"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { visibleItemIdsForBoard } from "@/lib/serverVisibility";
import { takeScheduleSnapshot, type SnapshotData } from "@/lib/scheduleSnapshotServer";
import { UserError } from "@/shared/lib/userError";

/**
 * 看板在某一天結束時的時程(時程比較「指定日期」用):取 day <= 那天的最新一份快照。
 * day 是實際用的那一份的日期(沒有變動的日子沒有快照,所以可能比要的那天早);
 * 那天之前沒有任何快照就是 null,earliest 是最早一份的日期。只回看得到的項目。
 */
export async function getScheduleAt(
  boardId: string,
  date: string
): Promise<{ day: string | null; earliest: string | null; entries: { itemId: string; start: string; end: string }[] }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new UserError("日期格式不正確");

  const [snapshot, first] = await Promise.all([
    prisma.scheduleSnapshot.findFirst({ where: { boardId, day: { lte: date } }, orderBy: { day: "desc" } }),
    prisma.scheduleSnapshot.findFirst({ where: { boardId }, orderBy: { day: "asc" }, select: { day: true } }),
  ]);
  if (!snapshot) return { day: null, earliest: first?.day ?? null, entries: [] };
  const visible = await visibleItemIdsForBoard(boardId, session);
  const data = snapshot.data as SnapshotData;
  return {
    day: snapshot.day,
    earliest: first?.day ?? snapshot.day,
    entries: Object.entries(data)
      .filter(([itemId]) => visible.has(itemId))
      .map(([itemId, [start, end]]) => ({ itemId, start, end })),
  };
}

/** 打開時程比較時順手留一份今天的(跟最新一份一樣就不存),至少讓歷史從有人用的這天開始。 */
export async function ensureScheduleSnapshot(boardId: string): Promise<void> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  await takeScheduleSnapshot(boardId);
}
