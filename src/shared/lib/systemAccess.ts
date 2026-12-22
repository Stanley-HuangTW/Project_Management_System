import type { IssueRole, MaterialsRole } from "./userSystemRoles";

/**
 * 誰能進哪個系統。純函式,不碰資料庫。
 *
 * 各系統共用帳號:專案管理系統看 UserRole(ADMIN / SUPERVISOR / MEMBER)與 pmAccess,
 * ISSUE TRACKER 看 issueRole(回報人 / 處理人 / 管理者),費用申請系統看 expenseAccess(預設可進),
 * 物料採購系統看 materialsRole(請購人 / 採購 / 物料管理,預設請購人;null = 不能進)。
 * 管理者(ADMIN)四個系統都一律可進,在 ISSUE TRACKER 裡等同管理者、在物料採購系統裡等同物料管理。
 */

export type AccessUser = {
  role: "ADMIN" | "SUPERVISOR" | "MEMBER";
  pmAccess: boolean;
  issueRole: IssueRole | null;
  expenseAccess: boolean;
  materialsRole: MaterialsRole | null;
};

export type SystemAccess = { pm: boolean; issues: boolean; expense: boolean; materials: boolean };

export function systemAccess(user: AccessUser): SystemAccess {
  if (user.role === "ADMIN") return { pm: true, issues: true, expense: true, materials: true };
  return { pm: user.pmAccess, issues: user.issueRole !== null, expense: user.expenseAccess, materials: user.materialsRole !== null };
}

/**
 * 登入後(或打開根網址)要去哪裡。能進 ISSUE TRACKER 又能進別的系統才出現選擇頁;
 * 能進專案管理、不能進 ISSUE TRACKER 的人(包含每個人預設的「專案管理 + 費用申請」)行為跟以前完全一樣:
 * 直接進看板,費用申請與物料採購從側邊欄切換。沒有專案管理、也沒有 ISSUE TRACKER,但費用申請與物料採購都能進的人才出現選擇頁;
 * 只能進其中一個的人直接進那個系統(/expense、/materials)。
 */
export function postLoginPath(access: SystemAccess): "/boards" | "/issues" | "/expense" | "/materials" | "/select-system" | "/no-access" {
  if (access.issues && (access.pm || access.expense || access.materials)) return "/select-system";
  if (access.pm) return "/boards";
  if (access.issues) return "/issues";
  if (access.expense && access.materials) return "/select-system";
  if (access.expense) return "/expense";
  if (access.materials) return "/materials";
  return "/no-access";
}

/** 在 ISSUE TRACKER 裡的有效角色:管理者(ADMIN)一律等同管理者;沒有角色 = 不能進。 */
export function effectiveIssueRole(user: Pick<AccessUser, "role" | "issueRole">): IssueRole | null {
  if (user.role === "ADMIN") return "MANAGER";
  return user.issueRole;
}
