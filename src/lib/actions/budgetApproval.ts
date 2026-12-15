"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { canViewBudgetOn } from "@/lib/budgetAccessServer";
import type { BudgetScope } from "@/lib/actions/budget";
import { approvalRows, type ApprovalRow } from "@/lib/budgetApproval";

/**
 * 人力、材料預算的待核准狀態(見 budgetApproval.ts):人力規劃表、樣機 BOM 算出來的是「估算」,
 * 要經過費用申請的「專案預算申請單」簽核通過(applyApprovedBudget),才變成核准預算——這裡只讀、不能直接核準。
 */

/** 預算申請單的摘要(費用申請系統的 ExpenseBudgetRequest;單號畫面上寫 EB-0001)。 */
export type BudgetRequestSummary = { id: string; number: number; decidedAt: string | null };

export type BudgetApprovalState = {
  /** 這些估算屬於哪塊看板(核準時要帶);專案群組、沒有看板的範圍是 null。 */
  boardId: string | null;
  rows: ApprovalRow[];
  /** 這塊看板最近一張已核准的預算申請單;沒有就是 null。 */
  approvedRequest: BudgetRequestSummary | null;
  /** 這塊看板簽核中的預算申請單(最近一張);沒有就是 null。 */
  pendingRequest: BudgetRequestSummary | null;
};

const NONE: BudgetApprovalState = { boardId: null, rows: [], approvedRequest: null, pendingRequest: null };

/** 預算頁正在看的範圍的待核準狀態:單一階段只看那個階段,整個看板看全部階段;專案群組沒有核準。 */
export async function getBudgetApproval(scope: BudgetScope): Promise<BudgetApprovalState> {
  const session = await requireSession();
  let boardId: string | null = null;
  let onlyPhaseId: string | null = null;
  if (scope.kind === "board") boardId = scope.id;
  else if (scope.kind === "phase") {
    const phase = await prisma.budgetPhase.findUnique({ where: { id: scope.id }, select: { boardId: true } });
    boardId = phase?.boardId ?? null;
    onlyPhaseId = scope.id;
  } else if (scope.kind === "item") {
    const item = await prisma.item.findUnique({ where: { id: scope.id }, select: { boardId: true } });
    boardId = item?.boardId ?? null;
  }
  if (!boardId) return NONE;
  await requireBoardAccess(boardId, session);
  // 看不到這塊看板預算的人,連「有待核準」都不該知道金額。
  if (!(await canViewBudgetOn(boardId, session))) return NONE;
  const state = await loadApproval(boardId);
  return onlyPhaseId ? { ...state, rows: state.rows.filter((r) => r.phaseId === onlyPhaseId) } : state;
}

async function loadApproval(boardId: string): Promise<BudgetApprovalState> {
  const [phases, estimates, budgets, approvedRow, pendingRow] = await Promise.all([
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.budgetEstimate.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true } }),
    prisma.budget.findMany({
      where: { phase: { boardId }, category: { in: ["LABOUR", "MATERIAL"] } },
      select: { phaseId: true, category: true, amount: true, note: true, approvedAt: true, approvedById: true },
    }),
    prisma.expenseBudgetRequest.findFirst({
      where: { boardId, status: "APPROVED" },
      orderBy: { decidedAt: "desc" },
      select: { id: true, number: true, decidedAt: true },
    }),
    prisma.expenseBudgetRequest.findFirst({
      where: { boardId, status: "PENDING" },
      orderBy: { submittedAt: "desc" },
      select: { id: true, number: true, decidedAt: true },
    }),
  ]);
  const summary = (r: { id: string; number: number; decidedAt: Date | null } | null): BudgetRequestSummary | null =>
    r ? { id: r.id, number: r.number, decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null } : null;
  const approverIds = [...new Set(budgets.map((b) => b.approvedById).filter((id): id is string => !!id))];
  const approvers = approverIds.length ? await prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(approvers.map((u) => [u.id, u.name]));

  return {
    boardId,
    rows: approvalRows(
      phases,
      estimates,
      budgets.map((b) => ({ ...b, approvedByName: b.approvedById ? (nameOf.get(b.approvedById) ?? null) : null }))
    ),
    approvedRequest: summary(approvedRow),
    pendingRequest: summary(pendingRow),
  };
}
