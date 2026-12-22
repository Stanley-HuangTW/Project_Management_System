/**
 * 帳號上「各系統角色」的定義。這些是使用者資料本身的欄位(User.issueRole、處理線 lanes),
 * 使用者管理頁、系統入口判斷、ISSUE TRACKER 都要用,所以放在共用,不屬於任何一個系統。
 */

export type IssueRole = "REPORTER" | "HANDLER" | "MANAGER";

export const ISSUE_ROLE_LABELS: Record<IssueRole, string> = {
  REPORTER: "回報人",
  HANDLER: "處理人",
  MANAGER: "管理者",
};

export type IssueLane = "SALES" | "FAE" | "RD";

export const ISSUE_LANES: IssueLane[] = ["SALES", "FAE", "RD"];
export const ISSUE_LANE_LABELS: Record<IssueLane, string> = { SALES: "Sales", FAE: "FAE", RD: "RD" };

/** 物料採購系統的角色(User.materialsRole)。null = 不能進;管理者(ADMIN)一律等同物料管理。 */
export type MaterialsRole = "REQUESTER" | "BUYER" | "MANAGER";

export const MATERIALS_ROLES: MaterialsRole[] = ["REQUESTER", "BUYER", "MANAGER"];
export const MATERIALS_ROLE_LABELS: Record<MaterialsRole, string> = {
  REQUESTER: "請購人",
  BUYER: "採購",
  MANAGER: "物料管理",
};
