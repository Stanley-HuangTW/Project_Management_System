"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess, requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { notifyEmailIfNeeded } from "@/shared/lib/notify";
import { assertCanEditAssignment, isLeaderOfItemGroup, upsertAssignmentFor } from "@/lib/assignmentServer";
import { logActivity } from "@/shared/lib/activityLog";
import { itemLink } from "@/shared/lib/notificationLink";

/** 畫面用:這個人在這個項目上,指派時能不能選團隊以外的人(不受「主管只管自己團隊」限制)。 */
export async function canAssignToAnyone(itemId: string): Promise<boolean> {
  const session = await requireSession();
  await requireItemBoardAccess(itemId, session);
  if (session.role !== "SUPERVISOR") return true; // 其他身分本來就沒有這個限制
  return isLeaderOfItemGroup(itemId, session.userId);
}

export async function listAssignments(itemId: string) {
  const session = await requireSession();
  const item = await prisma.item.findUnique({ where: { id: itemId }, select: { boardId: true } });
  if (item) await requireBoardAccess(item.boardId, session);
  return prisma.assignment.findMany({
    where: { itemId },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });
}

export async function upsertAssignment(
  /** Not trusted for authorization — see requireItemBoardAccess below. */
  _boardId: string,
  itemId: string,
  userId: string,
  allocationPct: number
) {
  const session = await requireSession();
  const result = await upsertAssignmentFor(session, itemId, userId, allocationPct);
  if (result.newlyAssignedOther) {
    await notifyEmailIfNeeded(userId, "ASSIGNED", `指派給你,配置 ${result.pct}%`, itemLink(result.boardId, itemId));
  }
  revalidatePath(`/boards/${result.boardId}`);
}

export async function removeAssignment(
  /** Not trusted for authorization — see requireItemBoardAccess below. */
  _boardId: string,
  itemId: string,
  userId: string
) {
  const session = await requireSession();
  const boardId = await requireItemBoardAccess(itemId, session);
  await assertCanEditAssignment(boardId, itemId, session);
  const assignee = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  await prisma.assignment.delete({
    where: { itemId_userId: { itemId, userId } },
  });
  if (assignee) {
    await logActivity(itemId, session.userId, `移除人員分配:${assignee.name}`);
  }
  revalidatePath(`/boards/${boardId}`);
}
