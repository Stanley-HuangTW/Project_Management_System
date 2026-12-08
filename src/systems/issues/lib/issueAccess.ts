/**
 * ISSUE TRACKER 的存取規則。純函式,不碰資料庫:誰能進哪個系統、案件誰能改什麼。
 *
 * 兩個系統共用帳號:專案管理系統看 UserRole(ADMIN / SUPERVISOR / MEMBER)與 pmAccess,
 * ISSUE TRACKER 看 issueRole(回報人 / 處理人 / 管理者)。管理者(ADMIN)兩邊都一律可進,
 * 在 ISSUE TRACKER 裡等同管理者。
 */

import type { IssueRole } from "@/shared/lib/userSystemRoles";

// 角色定義與「誰能進哪個系統」已搬到共用(使用者管理頁、系統入口也要用);這裡轉出,ISSUE 的程式照舊從這裡引用。
export { ISSUE_ROLE_LABELS, type IssueRole } from "@/shared/lib/userSystemRoles";
export { effectiveIssueRole, systemAccess, postLoginPath, type AccessUser, type SystemAccess } from "@/shared/lib/systemAccess";

/** 選項管理(原 _mgt 分頁)、刪除案件、解除鎖定、改派:只有管理者。 */
export function canManageIssues(role: IssueRole | null): boolean {
  return role === "MANAGER";
}

export type IssueCaseFacts = {
  reporterId: string | null;
  assigneeIds: string[];
  /** 已經有人確認完成 → 鎖定。 */
  locked: boolean;
};

/**
 * 能不能改「回報的內容」(客戶、機型、描述…):
 * 管理者隨時可以;其他人只能改尚未鎖定的案件 —— 處理人改自己負責或還沒人負責的,回報人改自己回報的。
 */
export function canEditReportFields(role: IssueRole | null, userId: string, c: IssueCaseFacts): boolean {
  if (role === null) return false;
  if (role === "MANAGER") return true;
  if (c.locked) return false;
  if (c.reporterId === userId) return true;
  return role === "HANDLER" && (c.assigneeIds.length === 0 || c.assigneeIds.includes(userId));
}

/**
 * 能不能改「處理的內容」(狀態、結案日、更換零件、RMA、處理單位、機器計數…):
 * 回報人不能(他只回報,不處理);處理人限自己負責或還沒人負責的案件;管理者隨時。
 */
export function canEditHandlingFields(role: IssueRole | null, userId: string, c: IssueCaseFacts): boolean {
  if (role === "MANAGER") return true;
  if (role !== "HANDLER" || c.locked) return false;
  return c.assigneeIds.length === 0 || c.assigneeIds.includes(userId);
}

/** 時間軸留言:沒鎖定的案件所有人都能留言;鎖定後只有管理者與負責的處理人能補寫(「處理人可補時間軸」)。 */
export function canAddLog(role: IssueRole | null, userId: string, c: IssueCaseFacts): boolean {
  if (role === null) return false;
  if (role === "MANAGER") return true;
  if (!c.locked) return true;
  return role === "HANDLER" && c.assigneeIds.includes(userId);
}

/** 直接確認案件完成(鎖定,不經簽核):案件要已經是 TC 或 PC;只有管理者。一般的結案走「結案簽核」。 */
export function canConfirmCase(
  role: IssueRole | null,
  userId: string,
  c: IssueCaseFacts & { status: "OPEN" | "TC" | "PC" | "NA" }
): boolean {
  if (role === null || c.locked) return false;
  if (c.status !== "TC" && c.status !== "PC") return false;
  return role === "MANAGER";
}

/** 負責人「接手」:處理人對還沒人負責、尚未鎖定的案件,可以把自己加為負責人。 */
export function canClaimCase(role: IssueRole | null, c: IssueCaseFacts): boolean {
  return role === "HANDLER" && !c.locked && c.assigneeIds.length === 0;
}
