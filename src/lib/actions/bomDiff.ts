"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { logAudit } from "@/shared/lib/activityLog";
import { summariseBom, type BomNode } from "@/lib/bom";
import { loadBomColumns } from "@/lib/bomColumnsServer";
import { loadBomLineInputs, parseSnapshotLines } from "@/lib/bomHistory";
import { diffBoms, type BomDiff } from "@/lib/bomDiff";
import { buildBomDiffWorkbook } from "@/lib/export/bomDiffWorkbook";

/**
 * 兩份樣機 BOM 的差異(例如 EVT 到 DVT)。唯讀:看得到 BOM 的人就能比,
 * 看不到預算金額的人跟 BOM 本身一樣不行(比出來的是單價與小計)。
 */

/** 一份 BOM 的某個版本:沒有 snapshotId = 現在的樣子;有就是那個基準線 / 每日快照(要屬於同一份 BOM)。 */
export type BomRef = { product: string; phaseId: string; snapshotId?: string };

export type BomDiffResult = { diff: BomDiff; baseLabel: string; targetLabel: string } | { error: string };

type Loaded = {
  boardName: string;
  baseLabel: string;
  targetLabel: string;
  diff: BomDiff;
};

/** 這個版本的列;還有它在畫面上的說明(現在 / 基準線「X」/ 12/17 開始時)。 */
async function loadVersion(boardId: string, ref: BomRef): Promise<{ nodes: BomNode[]; version: string } | { error: string }> {
  if (!ref.snapshotId) {
    return { nodes: summariseBom(await loadBomLineInputs(boardId, ref.product, ref.phaseId)).nodes, version: "現在" };
  }
  const snap = await prisma.bomSnapshot.findFirst({
    where: { id: ref.snapshotId, boardId, product: ref.product, phaseId: ref.phaseId },
    select: { kind: true, label: true, day: true, createdAt: true, createdByName: true, lines: true },
  });
  if (!snap) return { error: "找不到這個版本(可能已經被刪除)" };
  return {
    nodes: summariseBom(parseSnapshotLines(snap.lines)).nodes,
    version: snap.kind === "BASELINE" ? `基準線「${snap.label}」` : `${snap.day ?? ""} 開始時`,
  };
}

async function compute(boardId: string, base: BomRef, target: BomRef): Promise<Loaded | { error: string }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  if (await hideBudgetOn(boardId, session)) return { error: "你的角色看不到預算金額" };

  if (!base?.product || !base?.phaseId || !target?.product || !target?.phaseId) return { error: "請選好要比的兩份 BOM" };
  if (base.product === target.product && base.phaseId === target.phaseId && (base.snapshotId ?? "") === (target.snapshotId ?? "")) {
    return { error: "兩邊是同一份 BOM 的同一個版本,沒有什麼好比的" };
  }

  const [board, phases] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, select: { name: true } }),
    prisma.budgetPhase.findMany({ where: { boardId }, select: { id: true, name: true } }),
  ]);
  if (!board) return { error: "找不到這個看板" };
  const phaseName = new Map(phases.map((p) => [p.id, p.name]));
  if (!phaseName.has(base.phaseId) || !phaseName.has(target.phaseId)) return { error: "找不到這個階段" };

  const [baseLoaded, targetLoaded, columns] = await Promise.all([loadVersion(boardId, base), loadVersion(boardId, target), loadBomColumns(boardId)]);
  if ("error" in baseLoaded) return { error: baseLoaded.error };
  if ("error" in targetLoaded) return { error: targetLoaded.error };
  // 同一份 BOM 比不同版本:標題要看得出是哪個版本;不同份 BOM 比「現在」就維持原本的寫法。
  const labelOf = (ref: BomRef, version: string) => {
    const bom = `${ref.product} / ${phaseName.get(ref.phaseId) ?? ""}`;
    return ref.snapshotId || (base.product === target.product && base.phaseId === target.phaseId) ? `${bom}(${version})` : bom;
  };
  const baseLabel = labelOf(base, baseLoaded.version);
  const targetLabel = labelOf(target, targetLoaded.version);
  const baseNodes = baseLoaded.nodes;
  const targetNodes = targetLoaded.nodes;
  if (baseNodes.length === 0) return { error: `「${baseLabel}」還沒有 BOM,沒有東西可以比` };
  if (targetNodes.length === 0) return { error: `「${targetLabel}」還沒有 BOM,沒有東西可以比` };

  // 人員欄位的值是使用者 id,報表上要寫姓名。
  const userNames = columns.some((c) => c.type === "PERSON")
    ? new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]))
    : new Map<string, string>();

  return {
    boardName: board.name,
    baseLabel,
    targetLabel,
    diff: diffBoms(baseNodes, targetNodes, columns, (id) => userNames.get(id) ?? id),
  };
}

/** 基準(舊)與對象(新)兩份 BOM 的差異。 */
export async function compareBoms(boardId: string, base: BomRef, target: BomRef): Promise<BomDiffResult> {
  const out = await compute(boardId, base, target);
  if ("error" in out) return out;
  return { diff: out.diff, baseLabel: out.baseLabel, targetLabel: out.targetLabel };
}

function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80);
}

export async function exportBomDiff(
  boardId: string,
  base: BomRef,
  target: BomRef
): Promise<{ filename: string; base64: string } | { error: string }> {
  const out = await compute(boardId, base, target);
  if ("error" in out) return out;
  const buffer = await buildBomDiffWorkbook({
    boardName: out.boardName,
    baseLabel: out.baseLabel,
    targetLabel: out.targetLabel,
    diff: out.diff,
  });
  const session = await requireSession();
  await logAudit("COST", session.userId, `匯出 BOM 差異「${out.baseLabel}」→「${out.targetLabel}」`, boardId);
  return {
    filename: `${safeFilename(out.boardName)}-BOM差異-${safeFilename(out.baseLabel.replace(" / ", "_"))}-${safeFilename(out.targetLabel.replace(" / ", "_"))}.xlsx`,
    base64: buffer.toString("base64"),
  };
}
