import { prisma } from "@/shared/lib/prisma";
import type { ExpenseSubjectType } from "@/shared/lib/expenseSubjects";
import { NRE_CATEGORIES_OF_EXPENSE_TYPE, type NreSubItemCategory, type NreSubItemInfo } from "@/shared/lib/nreSubItems";

/** 全部子項(依類別、順序)。專案管理的報價單與費用申請的申請表單共用。 */
export async function loadNreSubItems(): Promise<NreSubItemInfo[]> {
  const rows = await prisma.nreSubItem.findMany({ orderBy: [{ category: "asc" }, { order: "asc" }, { createdAt: "asc" }] });
  return rows
    .filter((r): r is typeof r & { category: NreSubItemCategory } => r.category !== "LABOUR")
    .map((r) => ({ id: r.id, category: r.category, name: r.name, subject: r.subject ?? "", order: r.order }));
}

/** 費用申請某一類(A–E)底下可選的子項。 */
export async function loadNreSubItemsForType(type: ExpenseSubjectType): Promise<NreSubItemInfo[]> {
  const categories = NRE_CATEGORIES_OF_EXPENSE_TYPE[type];
  return (await loadNreSubItems()).filter((s) => categories.includes(s.category));
}
