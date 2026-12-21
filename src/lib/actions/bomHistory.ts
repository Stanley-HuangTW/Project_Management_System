"use server";

import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { canEditBoardBudget } from "@/lib/boardBudgetRights";
import { loadBomLineInputs } from "@/lib/bomHistory";

/**
 * BOM 的歷史版本(見 lib/bomHistory.ts):每份 BOM 的基準線(手動設,記名稱、時間與設定的人)與每日快照(每天第一次修改之前自動留的)。
 * 看得到這份 BOM 的人可以看清單與拿來比較;設定、刪除基準線要有編輯樣機 BOM 的權限。
 */

export type BomVersionInfo = {
  id: string;
  /** 基準線的名稱;每日快照是空字串。 */
  label: string;
  /** 每日快照是哪一天開始時的樣子 "YYYY-MM-DD";基準線是 null。 */
  day: string | null;
  /** 建立時間 ISO。 */
  createdAt: string;
  /** 設定的人;每日快照是自動留的,空字串。 */
  createdByName: string;
  lineCount: number;
};

export type BomHistory = {
  baselines: BomVersionInfo[];
  /** 每天的快照,新的在前。 */
  days: BomVersionInfo[];
  canEdit: boolean;
};

const MAX_BASELINES_PER_BOM = 50;
const MAX_LABEL = 60;

async function readGuard(boardId: string) {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  return { session, hidden: await hideBudgetOn(boardId, session) };
}

const toInfo = (s: { id: string; label: string; day: string | null; createdAt: Date; createdByName: string; lineCount: number }): BomVersionInfo => ({
  id: s.id,
  label: s.label,
  day: s.day,
  createdAt: s.createdAt.toISOString(),
  createdByName: s.createdByName,
  lineCount: s.lineCount,
});

/** 一份 BOM 的歷史版本清單。看不到預算金額的人跟 BOM 本身一樣看不到。 */
export async function listBomHistory(boardId: string, product: string, phaseId: string): Promise<BomHistory | { error: string }> {
  const { session, hidden } = await readGuard(boardId);
  if (hidden) return { error: "你的角色看不到預算金額" };
  const rows = await prisma.bomSnapshot.findMany({
    where: { boardId, product, phaseId },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, label: true, day: true, createdAt: true, createdByName: true, lineCount: true },
  });
  return {
    baselines: rows.filter((r) => r.kind === "BASELINE").map(toInfo),
    days: rows.filter((r) => r.kind === "DAILY").map(toInfo),
    canEdit: await canEditBoardBudget(boardId, session),
  };
}

/** 把這份 BOM 現在的樣子設成基準線:記下名稱、時間與設定的人,之後可以拿來跟任何一個版本比。 */
export async function createBomBaseline(boardId: string, product: string, phaseId: string, label: string): Promise<{ error?: string; id?: string }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  if (!(await canEditBoardBudget(boardId, session))) return { error: "權限不足:只有管理者、專案建立者與該分組的 Project Leader 可以設定 BOM 基準線" };
  const name = label.trim();
  if (name === "") return { error: "請幫基準線取個名字(例如「送審版」「DVT 凍結」)" };
  if (name.length > MAX_LABEL) return { error: `名稱太長了(上限 ${MAX_LABEL} 字)` };

  const phase = await prisma.budgetPhase.findFirst({ where: { id: phaseId, boardId }, select: { name: true } });
  if (!phase) return { error: "找不到這個階段" };
  const [lines, count, user] = await Promise.all([
    loadBomLineInputs(boardId, product, phaseId),
    prisma.bomSnapshot.count({ where: { boardId, product, phaseId, kind: "BASELINE" } }),
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
  ]);
  if (lines.length === 0) return { error: "這份 BOM 還沒有任何一列,沒有東西可以設成基準線" };
  if (count >= MAX_BASELINES_PER_BOM) return { error: `一份 BOM 最多 ${MAX_BASELINES_PER_BOM} 個基準線,請先刪掉不用的` };

  const created = await prisma.bomSnapshot.create({
    data: {
      boardId,
      phaseId,
      product,
      kind: "BASELINE",
      // 同一份 BOM 底下唯一;基準線不限一天一份,用時間戳記當代號就好。
      key: `base:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      label: name,
      lines: lines as unknown as Prisma.InputJsonValue,
      lineCount: lines.length,
      createdById: session.userId,
      createdByName: user?.name ?? "",
    },
  });
  await logAudit("COST", session.userId, `把 BOM「${product} / ${phase.name}」設成基準線「${name}」(${lines.length} 列)`, boardId);
  return { id: created.id };
}

export async function deleteBomBaseline(boardId: string, id: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  if (!(await canEditBoardBudget(boardId, session))) return { error: "權限不足:只有管理者、專案建立者與該分組的 Project Leader 可以刪除 BOM 基準線" };
  const snap = await prisma.bomSnapshot.findFirst({ where: { id, boardId, kind: "BASELINE" }, select: { label: true, product: true } });
  if (!snap) return { error: "找不到這個基準線" };
  await prisma.bomSnapshot.delete({ where: { id } });
  await logAudit("COST", session.userId, `刪除 BOM「${snap.product}」的基準線「${snap.label}」`, boardId);
  return {};
}
