import type { IssueRole } from "./userSystemRoles";

/**
 * 誰能進哪個系統。純函式,不碰資料庫。
 *
 * 各系統共用帳號:專案管理系統看 UserRole(ADMIN / SUPERVISOR / MEMBER)與 pmAccess,
 * ISSUE TRACKER 看 issueRole(回報人 / 處理人 / 管理者),費用申請系統看 expenseAccess(預設可進)。
 * 管理者(ADMIN)三個系統都一律可進,在 ISSUE TRACKER 裡等同管理者。
 */

export type AccessUser = {
  role: "ADMIN" | "SUPERVISOR" | "MEMBER";
  pmAccess: boolean;
  issueRole: IssueRole | null;
  expenseAccess: boolean;
};

export type SystemAccess = { pm: boolean; issues: boolean; expense: boolean };

export function systemAccess(user: AccessUser): SystemAccess {
  if (user.role === "ADMIN") return { pm: true, issues: true, expense: true };
  return { pm: user.pmAccess, issues: user.issueRole !== null, expense: user.expenseAccess };
}

/**
 * 登入後(或打開根網址)要去哪裡。能進 ISSUE TRACKER 又能進別的系統才出現選擇頁;
 * 能進專案管理、不能進 ISSUE TRACKER 的人(包含每個人預設的「專案管理 + 費用申請」)行為跟以前完全一樣:
 * 直接進看板,費用申請從側邊欄切換。只能進費用申請的人直接進 /expense。
 */
export function postLoginPath(access: SystemAccess): "/boards" | "/issues" | "/expense" | "/select-system" | "/no-access" {
  if (access.issues && (access.pm || access.expense)) return "/select-system";
  if (access.pm) return "/boards";
  if (access.issues) return "/issues";
  if (access.expense) return "/expense";
  return "/no-access";
}

/** 在 ISSUE TRACKER 裡的有效角色:管理者(ADMIN)一律等同管理者;沒有角色 = 不能進。 */
export function effectiveIssueRole(user: Pick<AccessUser, "role" | "issueRole">): IssueRole | null {
  if (user.role === "ADMIN") return "MANAGER";
  return user.issueRole;
}
