"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { logAudit } from "@/shared/lib/activityLog";
import { canLeadBoard } from "@/lib/gateSignersServer";
import { TRACE_STATUS_LABELS, TRACE_TEXT_FIELDS, type TraceLike, type TraceStatusValue } from "@/lib/traceability";

export type TraceRowData = TraceLike & { id: string; canDelete: boolean };

export type TraceView = {
  rows: TraceRowData[];
  gates: { id: string; name: string; closed: boolean }[];
  /** 能不能把已經綁關卡的列移走或刪掉(管理者、主管、Project Leader / PMD)。 */
  canLead: boolean;
};

const CLOSED_GATE = ["PASSED", "WAIVED"];

export async function listTraceRows(boardId: string): Promise<TraceView> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  const [rows, gates, canLead] = await Promise.all([
    prisma.traceRow.findMany({ where: { boardId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] }),
    prisma.gate.findMany({ where: { boardId }, orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, status: true } }),
    canLeadBoard(session, boardId),
  ]);
  return {
    canLead,
    gates: gates.map((g) => ({ id: g.id, name: g.name, closed: CLOSED_GATE.includes(g.status) })),
    rows: rows.map((r) => ({
      id: r.id,
      requirement: r.requirement,
      failureMode: r.failureMode,
      countermeasure: r.countermeasure,
      verification: r.verification,
      acceptance: r.acceptance,
      ownerId: r.ownerId,
      gateId: r.gateId,
      status: r.status,
      canDelete: canLead || (!r.gateId && r.createdById === session.userId),
    })),
  };
}

export async function addTraceRow(boardId: string): Promise<{ error?: string }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  const order = await prisma.traceRow.count({ where: { boardId } });
  await prisma.traceRow.create({ data: { boardId, order, createdById: session.userId } });
  revalidatePath(`/boards/${boardId}`);
  return {};
}

async function loadRow(id: string) {
  const session = await requireSession();
  const row = await prisma.traceRow.findUnique({ where: { id }, include: { gate: { select: { name: true, status: true } } } });
  if (!row) return null;
  await requireBoardAccess(row.boardId, session);
  return { session, row };
}

/** 一次改一格。已放行關卡的列是紀錄,不能改;移出原本綁定的關卡要專案主導者。 */
export async function updateTraceRow(id: string, patch: Partial<TraceLike>): Promise<{ error?: string }> {
  const found = await loadRow(id);
  if (!found) return { error: "找不到這一列,請重新整理" };
  const { session, row } = found;
  if (row.gate && CLOSED_GATE.includes(row.gate.status)) return { error: `這一列屬於已放行的「${row.gate.name}」,要先把閘門退回重審才能改` };

  const data: Partial<TraceLike> = {};
  for (const { key } of TRACE_TEXT_FIELDS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value.length > 2000) return { error: "內容太長了(上限 2000 字)" };
    data[key] = value.trim();
  }
  if (patch.ownerId !== undefined) data.ownerId = patch.ownerId || null;
  if (patch.status !== undefined) {
    if (!(patch.status in TRACE_STATUS_LABELS)) return { error: "狀態不正確" };
    data.status = patch.status as TraceStatusValue;
  }
  if (patch.gateId !== undefined && (patch.gateId || null) !== row.gateId) {
    const next = patch.gateId ? await prisma.gate.findUnique({ where: { id: patch.gateId }, select: { boardId: true, name: true, status: true } }) : null;
    if (patch.gateId && next?.boardId !== row.boardId) return { error: "找不到這個閘門" };
    if (next && CLOSED_GATE.includes(next.status)) return { error: `「${next.name}」已經放行,不能再掛新的項目` };
    if (row.gateId) {
      if (!(await canLeadBoard(session, row.boardId))) return { error: "把項目移出原本的關卡,要由管理者、主管或這塊看板的 Project Leader / PMD 來做" };
      await logAudit("GATE", session.userId, `追溯表「${row.requirement || "(未填)"}」的關卡由「${row.gate?.name}」改為「${next?.name ?? "(未指定)"}」`, row.boardId);
    }
    data.gateId = patch.gateId || null;
  }
  if (Object.keys(data).length === 0) return {};
  await prisma.traceRow.update({ where: { id }, data });
  revalidatePath(`/boards/${row.boardId}`);
  return {};
}

export async function deleteTraceRow(id: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const found = await loadRow(id);
  if (!found) return {};
  const { session, row } = found;
  if (row.gate && CLOSED_GATE.includes(row.gate.status)) return { error: `這一列屬於已放行的「${row.gate.name}」,不能刪除` };
  if (!(await canLeadBoard(session, row.boardId)) && (row.gateId || row.createdById !== session.userId)) {
    return { error: "已經掛到關卡的列,要由管理者、主管或這塊看板的 Project Leader / PMD 刪除" };
  }
  await prisma.traceRow.delete({ where: { id } });
  await logAudit("GATE", session.userId, `刪除追溯表的一列「${row.requirement || "(未填)"}」`, row.boardId);
  revalidatePath(`/boards/${row.boardId}`);
  return {};
}
