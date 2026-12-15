"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { NRE_CATEGORIES, NRE_LABELS, NRE_SECTIONS, NRE_SECTION_EXPENSE_TYPE, type NreCategoryKey } from "@/lib/nre";
import type { NreSubItemRow } from "@/lib/actions/nre";
import { subjectKey } from "@/shared/lib/expenseSubjects";
import { loadAllSubjectDefs } from "@/shared/lib/expenseSubjectsServer";
import { expenseTypeOfNreCategory } from "@/shared/lib/nreSubItems";
import { loadNreSubItems } from "@/shared/lib/nreSubItemsServer";

/**
 * NRE 報價單的「子項」(費用內容說明 + 對應的會計科目)的管理:只有管理者可以改,全公司共用一份。
 * 子項被刪掉,已經選了它的報價列只是變回「沒有子項」(會計科目還留著),金額不受影響。
 */

async function requireAdmin() {
  const session = await requireSession();
  if (session.role !== "ADMIN") throw new UserError("只有管理者可以管理 NRE 報價單的子項");
  return session;
}

/**
 * 全部子項(依類別、順序),以及每一大項(A–E)可以綁的會計科目:費用申請設定頁那一類的科目清單——
 * 子項的會計科目只能從這份清單選,專案管理的報價單與費用申請的申請表單才是同一份。
 */
export async function listNreSubItems(): Promise<{ items: NreSubItemRow[]; subjects: Record<string, { key: string; note: string }[]> }> {
  await requireAdmin();
  const [items, defs] = await Promise.all([loadNreSubItems(), loadAllSubjectDefs()]);
  return {
    items,
    subjects: Object.fromEntries(
      NRE_SECTIONS.filter((s) => NRE_SECTION_EXPENSE_TYPE[s.key]).map((s) => [s.key, defs[NRE_SECTION_EXPENSE_TYPE[s.key]].map((d) => ({ key: subjectKey(d), note: d.note }))])
    ),
  };
}

/** 新增(沒有 id)或修改(有 id)一個子項。驗證不過用回傳值帶回去(伺服器動作丟出的訊息在正式環境會被遮掉)。 */
export async function saveNreSubItem(input: {
  id?: string;
  category: NreCategoryKey;
  name: string;
  subject: string;
}): Promise<{ error?: string; id?: string }> {
  const session = await requireAdmin();
  if (!NRE_CATEGORIES.includes(input.category) || input.category === "LABOUR") return { error: "不認得這個類別(研發人力工時沒有子項)" };
  const name = input.name.trim();
  const subject = input.subject.trim();
  if (name === "") return { error: "請填費用內容說明" };
  if (name.length > 100) return { error: "費用內容說明太長了(上限 100 字)" };
  if (subject.length > 80) return { error: "會計科目太長了(上限 80 字)" };

  // 會計科目只能從費用申請設定頁那一類的科目清單選(不能自己亂打),不然兩個系統就對不上了;沒改科目的修改不檢查(清單後來改過也能改名稱)。
  const type = expenseTypeOfNreCategory(input.category);
  const unchanged = input.id ? (await prisma.nreSubItem.findUnique({ where: { id: input.id }, select: { subject: true } }))?.subject === subject : false;
  if (subject !== "" && type && !unchanged) {
    const defs = (await loadAllSubjectDefs())[type];
    if (!defs.some((d) => subjectKey(d) === subject)) return { error: "會計科目要從費用申請設定頁那一類的科目清單裡選" };
  }

  if (input.id) {
    const existing = await prisma.nreSubItem.findUnique({ where: { id: input.id }, select: { category: true } });
    if (!existing) return { error: "找不到這個子項" };
    // 類別不能改:已經選了它的報價列存的是那個類別,改了會跟預算的費用類別對不上。
    if (existing.category !== input.category) return { error: "子項的類別不能改,請新增一個、刪掉舊的" };
    await prisma.nreSubItem.update({ where: { id: input.id }, data: { name, subject: subject || null } });
    await logAudit("COST", session.userId, `修改 NRE 子項「${name}」(${NRE_LABELS[input.category]}),會計科目 ${subject || "(未指定)"}`);
    return { id: input.id };
  }
  const last = await prisma.nreSubItem.findFirst({ where: { category: input.category }, orderBy: { order: "desc" }, select: { order: true } });
  const created = await prisma.nreSubItem.create({
    data: { category: input.category, name, subject: subject || null, order: (last?.order ?? -1) + 1 },
  });
  await logAudit("COST", session.userId, `新增 NRE 子項「${name}」(${NRE_LABELS[input.category]}),會計科目 ${subject || "(未指定)"}`);
  return { id: created.id };
}

export async function deleteNreSubItem(id: string): Promise<{ error?: string }> {
  const session = await requireAdmin();
  const existing = await prisma.nreSubItem.findUnique({ where: { id }, select: { name: true, category: true, _count: { select: { lines: true } } } });
  if (!existing) return { error: "找不到這個子項" };
  await prisma.nreSubItem.delete({ where: { id } });
  await logAudit("COST", session.userId, `刪除 NRE 子項「${existing.name}」(${NRE_LABELS[existing.category]}),原本有 ${existing._count.lines} 列報價選了它`);
  return {};
}
