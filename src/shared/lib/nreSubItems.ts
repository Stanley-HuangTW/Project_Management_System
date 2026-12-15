import type { ExpenseSubjectType, SpendCategory } from "@/shared/lib/expenseSubjects";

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

/**
 * 費用申請的類型(A–E)+ 會計科目 → 報價列存成哪個 NRE 類別。D 委外與認證:科目記在「驗證與認證」(委外認證費用)的是委外認證,
 * 其他是委外設計;其餘四類一對一。子項掛在會計科目底下,所以類別看科目就知道,不用另外選。
 */
export function nreCategoryFor(type: ExpenseSubjectType, subjectCategory?: SpendCategory): NreSubItemCategory {
  if (type === "THIRD_PARTY") return subjectCategory === "CERTIFICATION" ? "CERTIFICATION" : "COMMISSIONED";
  return NRE_CATEGORIES_OF_EXPENSE_TYPE[type][0];
}

/** NRE 類別 → 費用申請的類型;研發人力工時(LABOUR,舊資料)沒有。 */
export function expenseTypeOfNreCategory(category: string): ExpenseSubjectType | null {
  for (const [type, categories] of Object.entries(NRE_CATEGORIES_OF_EXPENSE_TYPE)) {
    if ((categories as string[]).includes(category)) return type as ExpenseSubjectType;
  }
  return null;
}
