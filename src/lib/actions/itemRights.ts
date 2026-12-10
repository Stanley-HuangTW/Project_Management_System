"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { canManageGroupStructure } from "@/shared/lib/permissions";
import { loadGroupRoleContext } from "@/lib/groupRoleContext";
import { isItemAssignedToTeam } from "@/lib/itemAssignment";

/**
 * 這個人在這個工作項上,除了全站角色(管理者 / 主管 / 成員)之外,還有哪些「分組角色」給的權利。
 * 項目卡片分頁靠它決定哪些欄位能改——規則跟伺服器端擋的完全一樣(renameItem、setCellValue、itemProtoUnits 都是這幾條),
 * 不然 DM / Team Leader 會看到「不能改」、但其實伺服器允許。
 */
export type ItemRights = {
  /** 分組的結構權(Team Leader 或任何職能的 DM):可以改項目名稱、新增子項目。 */
  canStructure: boolean;
  /** Team Leader / PMD:可以改這個分組每個項目的時程。 */
  hasScheduleRole: boolean;
  /** 這個項目有指派給他管的那個職能的組員:可以改狀態與進度。 */
  isAssignedToGroupDiscipline: boolean;
};

export async function getItemRights(itemId: string): Promise<ItemRights> {
  const session = await requireSession();
  await requireItemBoardAccess(itemId, session);
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    include: { cellValues: true, assignments: true },
  });
  if (!item) return { canStructure: false, hasScheduleRole: false, isAssignedToGroupDiscipline: false };
  const [{ access, teamUserIds }, personColumns] = await Promise.all([
    loadGroupRoleContext(item.groupId, session.userId),
    prisma.column.findMany({ where: { boardId: item.boardId, type: "PERSON" }, select: { id: true } }),
  ]);
  return {
    canStructure: canManageGroupStructure(session.role, access.disciplines.size > 0),
    hasScheduleRole: access.hasScheduleRole,
    isAssignedToGroupDiscipline: isItemAssignedToTeam(item, personColumns.map((c) => c.id), teamUserIds),
  };
}
