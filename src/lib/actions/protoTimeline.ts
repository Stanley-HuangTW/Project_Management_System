"use server";

import { prisma } from "@/shared/lib/prisma";
import { getProtoPlanView } from "@/lib/actions/protoPlan";
import { loadProtoTimeline } from "@/lib/protoTimelineLoad";
import type { ProtoTimelineMachine } from "@/lib/protoSchedule";

/**
 * 預算頁「樣機計畫 → 樣機時程」要畫的資料:階段(照人力表的先後、帶顏色)與每台樣機及它的任務。
 * 權限跟樣機計畫一樣(看得到看板就看得到;工作項只列這個人看得到的)。唯讀。
 */
export async function getProtoTimelineView(boardId: string): Promise<{ phases: { id: string; name: string; color: string }[]; machines: ProtoTimelineMachine[] } | null> {
  const view = await getProtoPlanView(boardId);
  if (!view) return null;
  const rows = await prisma.budgetPhase.findMany({ where: { boardId }, select: { id: true, name: true, color: true } });
  const phases = view.phases.map((p) => ({ id: p.id, name: p.name, color: rows.find((r) => r.id === p.id)?.color ?? "" }));
  const rank = new Map(phases.map((p, i) => [p.id, i]));
  // 階段先後排,同階段維持樣機計畫的順序(Array.sort 穩定)。
  const ordered = [...view.machines].sort((a, b) => (rank.get(a.phaseId) ?? 1e9) - (rank.get(b.phaseId) ?? 1e9));
  return { phases, machines: await loadProtoTimeline(boardId, ordered, phases) };
}
