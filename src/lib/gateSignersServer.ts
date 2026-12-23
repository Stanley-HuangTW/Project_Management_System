import type { GroupRole, UserRole } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { canManageStructure } from "@/shared/lib/permissions";
import { notifyGateApprovalNeeded } from "@/shared/lib/approvalNotify";
import { PROJECT_ROLE_LABELS } from "@/lib/projectRoles";
import { planSigners } from "@/lib/gateSigners";

/** 一個必簽單位(分組角色或部門)現在是哪些人。userIds 空的 = 找不到人,閘門不能送審 / 放行。 */
export type SignerUnit = { key: string; label: string; userIds: string[]; names: string[] };

/** 管理者與主管,或這塊看板的 Project Leader / PMD。 */
export async function canLeadBoard(session: { role: UserRole; userId: string }, boardId: string): Promise<boolean> {
  if (canManageStructure(session.role)) return true;
  return (await prisma.groupRoleAssignment.count({ where: { userId: session.userId, role: { in: ["TEAM_LEADER", "PMD"] }, group: { boardId } } })) > 0;
}

/** 閘門綁了階段就看那個分組的角色,沒綁看整塊看板;部門由部門主管簽。 */
export async function loadSignerUnits(boardId: string, itemId: string | null, roles: GroupRole[], orgNodeIds: string[]): Promise<SignerUnit[]> {
  const item = itemId ? await prisma.item.findUnique({ where: { id: itemId }, select: { groupId: true } }) : null;
  const [assignments, nodes] = await Promise.all([
    roles.length
      ? prisma.groupRoleAssignment.findMany({
          where: { role: { in: roles }, group: item ? { id: item.groupId } : { boardId } },
          select: { role: true, userId: true, user: { select: { name: true } } },
        })
      : [],
    orgNodeIds.length
      ? prisma.orgNode.findMany({ where: { id: { in: orgNodeIds } }, select: { id: true, name: true, head: { select: { id: true, name: true } } } })
      : [],
  ]);
  const byRole = roles.map((role) => {
    const people = new Map(assignments.filter((a) => a.role === role).map((a) => [a.userId, a.user.name]));
    return { key: role as string, label: PROJECT_ROLE_LABELS[role], userIds: [...people.keys()], names: [...people.values()] };
  });
  const byDepartment = orgNodeIds.map((id) => {
    const node = nodes.find((n) => n.id === id);
    return {
      key: id,
      label: node ? `${node.name}(主管)` : "(已刪除的部門)",
      userIds: node?.head ? [node.head.id] : [],
      names: node?.head ? [node.head.name] : [],
    };
  });
  return [...byRole, ...byDepartment];
}

/**
 * 讓閘門的必簽人員跟著單位現況走(角色或部門主管換人)。已放行的閘門是紀錄,不動。
 * 待審中新補進來的人會收到簽核通知(notify=false 時由呼叫端自己通知)。
 */
export async function syncSigners(gateId: string, { notify = true }: { notify?: boolean } = {}): Promise<SignerUnit[]> {
  const gate = await prisma.gate.findUnique({
    where: { id: gateId },
    select: {
      boardId: true,
      itemId: true,
      status: true,
      createdById: true,
      signerRoles: true,
      signerOrgNodeIds: true,
      approvers: { select: { userId: true, required: true, decision: true } },
    },
  });
  if (!gate) return [];
  const roles = gate.signerRoles ?? [];
  const departments = gate.signerOrgNodeIds ?? [];
  if (roles.length + departments.length === 0) return [];
  const units = await loadSignerUnits(gate.boardId, gate.itemId, roles, departments);
  if (gate.status === "PASSED" || gate.status === "WAIVED") return units;

  const plan = planSigners(gate.approvers, units.flatMap((u) => u.userIds));
  if (plan.add.length + plan.require.length + plan.remove.length + plan.release.length === 0) return units;
  await prisma.$transaction([
    prisma.gateApprover.createMany({ data: plan.add.map((userId) => ({ gateId, userId, required: true })), skipDuplicates: true }),
    prisma.gateApprover.updateMany({ where: { gateId, userId: { in: plan.require } }, data: { required: true } }),
    prisma.gateApprover.deleteMany({ where: { gateId, userId: { in: plan.remove }, decision: null } }),
    prisma.gateApprover.updateMany({ where: { gateId, userId: { in: plan.release } }, data: { required: false } }),
  ]);
  if (notify && gate.status === "PENDING" && plan.add.length > 0) await notifyGateApprovalNeeded(gateId, gate.createdById ?? "", plan.add);
  return units;
}

/** 找不到人的必簽單位。 */
export function missingUnitBlockers(units: SignerUnit[]): string[] {
  return units.filter((u) => u.userIds.length === 0).map((u) => `必簽單位「${u.label}」在這裡沒有指定人員`);
}
