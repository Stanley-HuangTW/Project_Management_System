import type { ExpenseSubjectType } from "@/shared/lib/expenseSubjects";

/**
 * NRE 報價單的「子項」(費用內容說明 → 綁一個會計科目)的共用型別與對照。
 * 專案管理系統的 NRE 報價單與費用申請系統的申請表單用同一份子項清單(NreSubItem 表),
 * 子項綁的會計科目必須是費用申請設定頁那一類的科目清單裡有的。
 */
export type NreSubItemCategory = "PROTOTYPE" | "EQUIPMENT" | "TOOLING" | "COMMISSIONED" | "CERTIFICATION" | "TRAVEL";

export type NreSubItemInfo = {
  id: string;
  category: NreSubItemCategory;
  /** 費用內容說明。 */
  name: string;
  /** 會計科目「代碼 名稱」;沒有固定科目是空字串。 */
  subject: string;
  order: number;
};

/** 費用申請的類型(A–E)底下有哪些 NRE 類別的子項:D 委外與認證有委外設計、委外認證兩個。 */
export const NRE_CATEGORIES_OF_EXPENSE_TYPE: Record<ExpenseSubjectType, NreSubItemCategory[]> = {
  PROTO: ["PROTOTYPE"],
  EQUIPMENT: ["EQUIPMENT"],
  TOOLING: ["TOOLING"],
  THIRD_PARTY: ["COMMISSIONED", "CERTIFICATION"],
  TRAVEL: ["TRAVEL"],
};

/** NRE 類別 → 費用申請的類型;研發人力工時(LABOUR)沒有。 */
export function expenseTypeOfNreCategory(category: string): ExpenseSubjectType | null {
  for (const [type, categories] of Object.entries(NRE_CATEGORIES_OF_EXPENSE_TYPE)) {
    if ((categories as string[]).includes(category)) return type as ExpenseSubjectType;
  }
  return null;
}
