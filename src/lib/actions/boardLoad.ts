"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { canAccessBoard } from "@/shared/lib/boardAccess";
import { canManageStructure } from "@/shared/lib/permissions";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import { getWorkloadThreshold } from "@/lib/actions/workloadThreshold";
import { boardWithDataArgs, type UserOption } from "@/shared/types/board";
import { applyVisibility } from "@/lib/applyVisibility";
import { loadDmScopeSettings } from "@/lib/dmScopeServer";
import { loadProtoUsage } from "@/lib/protoUsageServer";
import { buildFullParentTree, buildSupervisorParentTree } from "@/lib/parentTaskTree";
import { computeMemberTaskBreakdown, computeMemberWeeklyLoad, computeWeekColumns, type MemberTask } from "@/lib/workload";
import { asPickerUser } from "@/shared/lib/suspension";

/**
 * 看板甘特圖下方的「人員工作量明細」與「樣機使用時程」:跟儀表板同一套元件與算法,只算這一塊看板。
 * 看得到看板的人才拿得到;工作項照可見範圍(私人項目不出現)。唯讀,調整走元件自己的動作(人員分配視窗、樣機百分比)。
 */
export async function loadBoardLoadPanels(boardId: string) {
  const session = await requireSession();
  if (!(await canAccessBoard(session, boardId))) return null;
  const [board, userRows, holidayRows, settings, threshold, dmScope] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, ...boardWithDataArgs }),
    prisma.user.findMany({ select: { id: true, name: true, supervisorId: true, avatarUrl: true, suspendedAt: true }, orderBy: { name: "asc" } }),
    listHolidays(),
    getSystemSettings(),
    getWorkloadThreshold(),
    loadDmScopeSettings(),
  ]);
  if (!board) return null;
  const visible = applyVisibility(board, session, dmScope);
  const boards = [visible];
  const holidays = toHolidaySet(holidayRows);
  const allUsers: UserOption[] = userRows.map(asPickerUser);

  const tasks = computeMemberTaskBreakdown(boards, allUsers.map((u) => u.id), holidays, settings.ownerDefaultAllocationPct);
  // 只列在這個看板上有工作的人。
  const members = allUsers.filter((u) => (tasks.get(u.id)?.length ?? 0) > 0);
  const weeks = computeWeekColumns(boards, holidays);
  const weekly = computeMemberWeeklyLoad(boards, members.map((u) => u.id), weeks, holidays, settings.ownerDefaultAllocationPct);
  const tasksByUser: Record<string, MemberTask[]> = {};
  const weeklyLoadByUser: Record<string, number[]> = {};
  for (const u of members) {
    tasksByUser[u.id] = tasks.get(u.id) ?? [];
    weeklyLoadByUser[u.id] = weekly.get(u.id) ?? [];
  }

  // 可以拖週格新增子工作:跟儀表板同一條規則(管理者看整棵樹,主管看自己與部屬的)。
  const team = allUsers.filter((u) => u.supervisorId === session.userId).map((u) => u.id);
  const parentTaskTree = session.role === "ADMIN" ? buildFullParentTree(boards, holidays) : buildSupervisorParentTree(boards, [session.userId, ...team], holidays);

  return {
    users: members.map((u) => ({ id: u.id, name: u.name })),
    tasksByUser,
    weeks,
    weeklyLoadByUser,
    threshold,
    canCreateSubtask: canManageStructure(session.role),
    parentTaskTree,
    allUsers,
    currentUserId: session.userId,
    userRole: session.role,
    proto: await loadProtoUsage(boards, weeks, holidays),
  };
}
