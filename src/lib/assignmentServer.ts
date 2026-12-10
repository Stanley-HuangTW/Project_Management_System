import { prisma } from "@/shared/lib/prisma";
import { canEditGanttItem } from "@/shared/lib/permissions";
import { requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { filterInAppRecipients } from "@/shared/lib/notify";
import { logActivity } from "@/shared/lib/activityLog";
import { normalizeAllocationPct } from "@/lib/allocationPct";
import { isItemAssignedToUser, isItemAssignedToTeam } from "@/lib/itemAssignment";
import { loadGroupRoleContext } from "@/lib/groupRoleContext";
import { subordinateIdsOf } from "@/lib/orgChartServer";
import { isGroupLeader } from "@/lib/groupLeaderServer";
import type { SessionPayload } from "@/shared/lib/jwt";
import { UserError } from "@/shared/lib/userError";

/**
 * Managing an item's Gantt Assignments is limited to the item's own
 * assignee(s), an ADMIN, a SUPERVISOR whose team includes an assignee, or a
 * group role — TEAM_LEADER/PMD (schedule role, group-wide) or a discipline DM
 * whose GroupMember roster includes an assignee — see canEditGanttItem.
 */
export async function assertCanEditAssignment(boardId: string, itemId: string, session: SessionPayload) {
  const [item, personColumns] = await Promise.all([
    prisma.item.findUnique({ where: { id: itemId }, include: { cellValues: true, assignments: true } }),
    prisma.column.findMany({ where: { boardId, type: "PERSON" }, select: { id: true } }),
  ]);
  const personColumnIds = personColumns.map((c) => c.id);
  const isAssigned = item ? isItemAssignedToUser(item, personColumnIds, session.userId) : false;
  const isTeamAssigned =
    item && session.role === "SUPERVISOR"
      ? isItemAssignedToTeam(item, personColumnIds, await subordinateIdsOf(session.userId))
      : false;
  const groupRole = item ? await loadGroupRoleContext(item.groupId, session.userId) : null;
  const isGroupTeamAssigned =
    item && groupRole ? isItemAssignedToTeam(item, personColumnIds, groupRole.teamUserIds) : false;
  if (
    !canEditGanttItem(
      session.role,
      isAssigned,
      isTeamAssigned || isGroupTeamAssigned,
      groupRole?.access.hasScheduleRole ?? false
    )
  ) {
    throw new UserError("權限不足:僅該項目的負責人或管理者可以調整人員分配");
  }
}

/**
 * 主管只能把任務指派給自己或自己團隊的成員;但這個項目所在分組的 Team Leader(那個分組的,或整個看板的)
 * 是專案的負責人,可以指派給任何人——被指派的人不一定是他的部屬。
 */
export async function isLeaderOfItemGroup(itemId: string, userId: string): Promise<boolean> {
  const item = await prisma.item.findUnique({ where: { id: itemId }, select: { groupId: true } });
  return item ? isGroupLeader(userId, item.groupId) : false;
}

export type AssignmentUpsertResult = {
  boardId: string;
  itemName: string;
  pct: number;
  /** 新指派給「別人」:要通知他(站內通知這裡已經建好,Email 由呼叫端決定一封一封寄還是合併寄)。 */
  newlyAssignedOther: boolean;
};

/**
 * 設定一個人在一個工作項上的人員分配:權限、主管只能指派自己團隊、寫入、活動紀錄、站內通知。
 * 不寄 Email、不 revalidate —— 單項(upsertAssignment)與批次(bulkAssignUsers)寄信的方式不一樣:
 * 單項一次一封;批次一封一封依序寄,項目一多整個請求就超時,所以批次是每個被指派的人合併寄一封。
 */
export async function upsertAssignmentFor(
  session: SessionPayload,
  itemId: string,
  userId: string,
  allocationPct: number
): Promise<AssignmentUpsertResult> {
  const boardId = await requireItemBoardAccess(itemId, session);
  await assertCanEditAssignment(boardId, itemId, session);
  const pct = normalizeAllocationPct(allocationPct);

  if (session.role === "SUPERVISOR" && userId !== session.userId) {
    if (!(await subordinateIdsOf(session.userId)).has(userId) && !(await isLeaderOfItemGroup(itemId, session.userId))) {
      throw new UserError("主管只能將任務指派給自己或自己團隊的成員(這個分組的 Project Leader 可以指派給任何人)");
    }
  }

  const [existing, item, assignee] = await Promise.all([
    prisma.assignment.findUnique({ where: { itemId_userId: { itemId, userId } } }),
    prisma.item.findUnique({ where: { id: itemId } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);

  await prisma.assignment.upsert({
    where: { itemId_userId: { itemId, userId } },
    create: { itemId, userId, allocationPct: pct },
    update: { allocationPct: pct },
  });

  if (assignee) {
    await logActivity(
      itemId,
      session.userId,
      existing ? `${assignee.name} 的人員分配調整為 ${pct}%` : `新增人員分配:${assignee.name} ${pct}%`
    );
  }

  const newlyAssignedOther = !existing && !!item && userId !== session.userId;
  if (newlyAssignedOther) {
    const [notifiableId] = await filterInAppRecipients(prisma, "ASSIGNED", [userId]);
    if (notifiableId) {
      await prisma.notification.create({
        data: { userId, actorId: session.userId, type: "ASSIGNED", itemId, message: `指派給你,配置 ${pct}%` },
      });
    }
  }
  return { boardId, itemName: item?.name ?? "", pct, newlyAssignedOther };
}
