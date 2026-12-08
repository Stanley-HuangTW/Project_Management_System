import type { IssueRole } from "./userSystemRoles";

/**
 * 誰能進哪個系統。純函式,不碰資料庫。
 *
 * 各系統共用帳號:專案管理系統看 UserRole(ADMIN / SUPERVISOR / MEMBER)與 pmAccess,
 * ISSUE TRACKER 看 issueRole(回報人 / 處理人 / 管理者)。管理者(ADMIN)兩邊都一律可進,
 * 在 ISSUE TRACKER 裡等同管理者。
 */

export type AccessUser = {
  role: "ADMIN" | "SUPERVISOR" | "MEMBER";
  pmAccess: boolean;
  issueRole: IssueRole | null;
};

export type SystemAccess = { pm: boolean; issues: boolean };

export function systemAccess(user: AccessUser): SystemAccess {
  if (user.role === "ADMIN") return { pm: true, issues: true };
  return { pm: user.pmAccess, issues: user.issueRole !== null };
}

/**
 * 登入後(或打開根網址)要去哪裡。兩個系統都能進才出現選擇頁;
 * 只能進專案管理的人行為跟以前完全一樣(直接進看板),不多一個選擇畫面。
 */
export function postLoginPath(access: SystemAccess): "/boards" | "/issues" | "/select-system" | "/no-access" {
  if (access.pm && access.issues) return "/select-system";
  if (access.pm) return "/boards";
  if (access.issues) return "/issues";
  return "/no-access";
}

/** 在 ISSUE TRACKER 裡的有效角色:管理者(ADMIN)一律等同管理者;沒有角色 = 不能進。 */
export function effectiveIssueRole(user: Pick<AccessUser, "role" | "issueRole">): IssueRole | null {
  if (user.role === "ADMIN") return "MANAGER";
  return user.issueRole;
}
