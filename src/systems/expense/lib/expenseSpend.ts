/**
 * 專案花費總覽(/expense/projects)誰看得到哪些專案。純函式。
 *
 * 管理者與總經理(預設簽核流程最後一個指定人員)看全部;管理者在設定頁另外指定:
 *   - 專案角色(預設 PMD、Project Leader):擔任這些角色的人看自己專案的;
 *   - 組織單位:這些單位的主管(與可代簽的副主管)看全部;
 *   - 指定的人:看全部。
 */
import type { GroupRole } from "@prisma/client";

export type SpendViewConfig = { roles: GroupRole[]; orgIds: string[]; userIds: string[] };

/** 沒有設定過時:每個專案的 PMD 與 Project Leader 看自己專案的。 */
export const DEFAULT_SPEND_VIEW: SpendViewConfig = { roles: ["PMD", "TEAM_LEADER"], orgIds: [], userIds: [] };

export type SpendScope = { all: true } | { all: false; boardIds: string[] };

export function spendScope(args: {
  isAdmin: boolean;
  userId: string;
  gmUserId: string | null;
  config: SpendViewConfig;
  /** 這個人擔任主管(或可代簽副主管)的組織單位 id。 */
  leadsOrgIds: string[];
  /** 這個人在各專案擔任的專案角色。 */
  heldRoles: { boardId: string; role: GroupRole }[];
}): SpendScope {
  if (args.isAdmin) return { all: true };
  if (args.gmUserId && args.gmUserId === args.userId) return { all: true };
  if (args.config.userIds.includes(args.userId)) return { all: true };
  if (args.leadsOrgIds.some((id) => args.config.orgIds.includes(id))) return { all: true };
  const boardIds = [...new Set(args.heldRoles.filter((h) => args.config.roles.includes(h.role)).map((h) => h.boardId))];
  return { all: false, boardIds };
}

export const canViewAnySpend = (scope: SpendScope): boolean => scope.all || scope.boardIds.length > 0;
