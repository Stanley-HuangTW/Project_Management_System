import { prisma } from "@/shared/lib/prisma";
import { DEFAULT_CATEGORY_INFO, type ExpenseSubjectType } from "@/shared/lib/expenseSubjects";

export type CategoryInfo = { code: string; name: string; detail: string };

const TYPES = Object.keys(DEFAULT_CATEGORY_INFO) as ExpenseSubjectType[];

/**
 * 每個 NRE 大項(A–E)目前的代碼、名稱與說明:管理者在費用申請設定頁改過的用改過的(ExpenseTypeConfig.label / detail),
 * 沒改過的用內建的。專案管理系統的 NRE 報價單與費用申請的畫面共用這一份。代碼(A–E)固定不能改。
 */
export async function loadCategoryInfo(): Promise<Record<ExpenseSubjectType, CategoryInfo>> {
  const rows = await prisma.expenseTypeConfig.findMany({ select: { type: true, label: true, detail: true } });
  const out = {} as Record<ExpenseSubjectType, CategoryInfo>;
  for (const type of TYPES) {
    const row = rows.find((r) => r.type === type);
    const base = DEFAULT_CATEGORY_INFO[type];
    out[type] = { code: base.code, name: row?.label?.trim() || base.name, detail: row?.detail?.trim() || base.detail };
  }
  return out;
}
