"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { NRE_CATEGORIES, NRE_LABELS, type NreCategoryKey } from "@/lib/nre";
import type { NreSubItemRow } from "@/lib/actions/nre";

/**
 * NRE 報價單的「子項」(費用內容說明 + 對應的會計科目)的管理:只有管理者可以改,全公司共用一份。
 * 子項被刪掉,已經選了它的報價列只是變回「沒有子項」(會計科目還留著),金額不受影響。
 */

async function requireAdmin() {
  const session = await requireSession();
  if (session.role !== "ADMIN") throw new UserError("只有管理者可以管理 NRE 報價單的子項");
  return session;
}

const toRow = (s: { id: string; category: NreCategoryKey; name: string; subject: string | null; order: number }): NreSubItemRow => ({
  id: s.id,
  category: s.category,
  name: s.name,
  subject: s.subject ?? "",
  order: s.order,
});

/** 全部子項(依類別、順序)。看得到系統設定的人才會用到;報價單的子項下拉由 getNreSheet 一起帶。 */
export async function listNreSubItems(): Promise<NreSubItemRow[]> {
  await requireAdmin();
  const rows = await prisma.nreSubItem.findMany({ orderBy: [{ category: "asc" }, { order: "asc" }, { createdAt: "asc" }] });
  return rows.map(toRow);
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
