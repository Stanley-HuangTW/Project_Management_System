"use server";

import { loadCategoryInfo } from "@/shared/lib/expenseCategoryInfoServer";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { NRE_LABELS } from "@/lib/nre";
import type { NreSubItemRow } from "@/lib/actions/nre";
import { subjectKey, type ExpenseSubjectType, type SpendCategory } from "@/shared/lib/expenseSubjects";
import { loadAllSubjectDefs } from "@/shared/lib/expenseSubjectsServer";
import { NRE_CATEGORIES_OF_EXPENSE_TYPE, expenseTypeOfNreCategory, nreCategoryFor } from "@/shared/lib/nreSubItems";
import { loadNreSubItems } from "@/shared/lib/nreSubItemsServer";

/**
 * NRE 報價單的「子項」(掛在會計科目底下的費用內容,例如 6360 材料費 → 物料、PCB 製作、機台模型購買)的管理:
 * 只有管理者可以改,全公司共用一份;專案管理的報價單與費用申請的申請表單都從這份讀。
 * 子項被刪掉,已經選了它的報價列只是變回「沒有子項」(會計科目與金額不受影響)。
 *
 * 子項掛在哪個會計科目底下(subject)必須是費用申請設定頁那一類的科目;沒有指定科目的子項,只有還沒選會計科目時才列得出來。
 * 存成哪個 NRE 類別由伺服器依「類型 + 科目」判斷(委外認證費用 → 委外認證,其餘 D 是委外設計),呼叫的人不用管。
 */

const TYPES = Object.keys(NRE_CATEGORIES_OF_EXPENSE_TYPE) as ExpenseSubjectType[];

async function requireAdmin() {
  const session = await requireSession();
  if (session.role !== "ADMIN") throw new UserError("只有管理者可以管理 NRE 報價單的子項");
  return session;
}

export type NreSubjectOption = { key: string; note: string; category?: SpendCategory };

/**
 * 全部子項(依類別、順序),以及每一類(A–E)可以掛的會計科目:費用申請設定頁那一類的科目清單。
 * subjects 的鑰匙是費用申請的類型(PROTO、EQUIPMENT、TOOLING、THIRD_PARTY、TRAVEL)。
 */
export async function listNreSubItems(): Promise<{
  items: NreSubItemRow[];
  subjects: Record<ExpenseSubjectType, NreSubjectOption[]>;
  /** 每一大項目前的代碼、名稱、說明(費用申請設定頁改過的用改過的)。 */
  categories: Awaited<ReturnType<typeof loadCategoryInfo>>;
}> {
  await requireAdmin();
  const [items, defs, categories] = await Promise.all([loadNreSubItems(), loadAllSubjectDefs(), loadCategoryInfo()]);
  const subjects = Object.fromEntries(
    TYPES.map((type) => [type, defs[type].map((d) => ({ key: subjectKey(d), note: d.note, ...(d.category ? { category: d.category } : {}) }))])
  ) as Record<ExpenseSubjectType, NreSubjectOption[]>;
  return { items, subjects, categories };
}

/** 新增(沒有 id)或修改(有 id)一個子項。驗證不過用回傳值帶回去(伺服器動作丟出的訊息在正式環境會被遮掉)。 */
export async function saveNreSubItem(input: {
  id?: string;
  /** 費用申請的類型(A–E)。修改時不能換類型。 */
  type: ExpenseSubjectType;
  /** 掛在哪個會計科目底下「代碼 名稱」;空白 = 沒有指定科目,只有還沒選會計科目時才列得出來。 */
  subject: string;
  /** 費用內容說明。 */
  name: string;
}): Promise<{ error?: string; id?: string }> {
  const session = await requireAdmin();
  if (!TYPES.includes(input.type)) return { error: "不認得這個類別" };
  const name = input.name.trim();
  const subject = input.subject.trim();
  if (name === "") return { error: "請填費用內容說明" };
  if (name.length > 100) return { error: "費用內容說明太長了(上限 100 字)" };
  if (subject.length > 80) return { error: "會計科目太長了(上限 80 字)" };

  const existing = input.id ? await prisma.nreSubItem.findUnique({ where: { id: input.id }, select: { category: true, subject: true } }) : null;
  if (input.id) {
    if (!existing) return { error: "找不到這個子項" };
    // 類型不能改:已經選了它的報價列、申請明細是那一類的。
    if (expenseTypeOfNreCategory(existing.category) !== input.type) return { error: "子項的類別不能改,請新增一個、刪掉舊的" };
  }

  const defs = (await loadAllSubjectDefs())[input.type];
  const def = defs.find((d) => subjectKey(d) === subject);
  // 科目只能從費用申請設定頁那一類的清單選(不能自己亂打),不然兩個系統就對不上了;沒改科目的修改不檢查(清單後來改過也能改名稱)。
  const unchanged = existing ? (existing.subject ?? "") === subject : false;
  if (subject !== "" && !def && !unchanged) return { error: "會計科目要從費用申請設定頁那一類的科目清單裡選" };
  const category = nreCategoryFor(input.type, def?.category);
  // 同一個類型、同一個科目底下不能有兩個同名的子項(選單上分不出誰是誰)。
  const duplicate = await prisma.nreSubItem.findFirst({
    where: {
      category: { in: NRE_CATEGORIES_OF_EXPENSE_TYPE[input.type] },
      subject: subject || null,
      name,
      ...(input.id ? { id: { not: input.id } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) return { error: "這個科目底下已經有同名的子項了" };
  const where = subject ? `會計科目 ${subject}` : "沒有指定科目";

  if (input.id) {
    await prisma.nreSubItem.update({ where: { id: input.id }, data: { name, subject: subject || null, category } });
    await logAudit("COST", session.userId, `修改 NRE 子項「${name}」(${NRE_LABELS[category]}),${where}`);
    return { id: input.id };
  }
  const last = await prisma.nreSubItem.findFirst({ where: { category }, orderBy: { order: "desc" }, select: { order: true } });
  const created = await prisma.nreSubItem.create({ data: { category, name, subject: subject || null, order: (last?.order ?? -1) + 1 } });
  await logAudit("COST", session.userId, `新增 NRE 子項「${name}」(${NRE_LABELS[category]}),${where}`);
  return { id: created.id };
}

export async function deleteNreSubItem(id: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const session = await requireAdmin();
  const existing = await prisma.nreSubItem.findUnique({ where: { id }, select: { name: true, category: true, _count: { select: { lines: true } } } });
  if (!existing) return { error: "找不到這個子項" };
  await prisma.nreSubItem.delete({ where: { id } });
  await logAudit("COST", session.userId, `刪除 NRE 子項「${existing.name}」(${NRE_LABELS[existing.category]}),原本有 ${existing._count.lines} 列報價選了它`);
  return {};
}
