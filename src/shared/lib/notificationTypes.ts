import type { NotificationType } from "@prisma/client";

/** 固定順序——設定頁面跟通知下拉選單的「每種類型一列」都照這個順序排。
 *  純資料,沒有 server 端的依賴,client component 可以直接 import。 */
export const ALL_NOTIFICATION_TYPES: NotificationType[] = [
  "ASSIGNED",
  "UPDATED",
  "COMMENTED",
  "AUTOMATION",
  "CREATED",
  "DELETED",
  "DEADLINE",
  "CHAT",
  "APPROVAL",
  "ISSUE_FLOW",
  "MATERIAL_FLOW",
];

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  ASSIGNED: "指派",
  UPDATED: "修改",
  COMMENTED: "留言",
  AUTOMATION: "自動化規則",
  CREATED: "新增項目",
  DELETED: "刪除項目",
  DEADLINE: "待辦事項期限提醒",
  CHAT: "對話(被提到、私訊與群組新訊息)",
  APPROVAL: "簽核(等你簽核、簽核結果)",
  ISSUE_FLOW: "ISSUE TRACKER 客服維修流程(案件輪到你、RD 回應、維修完成、卡關提醒)",
  MATERIAL_FLOW: "物料採購系統(備料申請送出、採購更新備料狀態、退回、到貨)",
};

/**
 * 一個人沒有特別設定過某種通知類型時用的預設值——跟加入這個偏好功能
 * 之前的既有行為一致:站內通知一律顯示,email 則只有指派與自動化規則
 * 會寄(原本寫死在 notify.ts 的 EMAIL_NOTIFICATION_TYPES 裡的那兩種)。
 */
export const DEFAULT_NOTIFICATION_PREFERENCE: Record<
  NotificationType,
  { inApp: boolean; email: boolean }
> = {
  ASSIGNED: { inApp: true, email: true },
  UPDATED: { inApp: true, email: false },
  COMMENTED: { inApp: true, email: false },
  AUTOMATION: { inApp: true, email: true },
  CREATED: { inApp: true, email: false },
  DELETED: { inApp: true, email: false },
  // 期限提醒是要人去做事的,email 預設也寄(個人與管理者都可以關)。
  DEADLINE: { inApp: true, email: true },
  // 被 @ 到、收到私訊,是有人在等你回的;同一段未讀只通知第一次,不會一則一封。
  CHAT: { inApp: true, email: true },
  // 等你簽、或送出的簽核有結果了:都是有人在等的事,email 預設也寄。
  APPROVAL: { inApp: true, email: true },
  // 案件輪到你處理:有人在等,email 預設也寄(還要系統設定「流程通知也寄 email」開著才會寄)。
  ISSUE_FLOW: { inApp: true, email: true },
  // 備料申請送出(採購要接)、備料狀態有更新(申請人在等):有人在等,email 預設也寄(還要系統設定的 email 總開關開著才會寄)。
  MATERIAL_FLOW: { inApp: true, email: true },
};
