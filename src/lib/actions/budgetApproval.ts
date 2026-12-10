"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { canViewBudgetOn } from "@/lib/budgetAccessServer";
import type { BudgetScope } from "@/lib/actions/budget";
import { APPROVAL_LABEL, PLAN_NOTE, approvalRows, type ApprovalCategory, type ApprovalRow } from "@/lib/budgetApproval";

/**
 * 人力、材料預算的核準(見 budgetApproval.ts):人力規劃表、樣機 BOM 算出來的是「估算」,
 * 預算核準人(總經理)核準之後,才變成核准預算。
 */

export type BudgetApprovalState = {
  /** 這些估算屬於哪塊看板(核準時要帶);專案群組、沒有看板的範圍是 null。 */
  boardId: string | null;
  /** 目前這個人能不能核準(是預算核準人)。 */
  canApprove: boolean;
  rows: ApprovalRow[];
};

const NONE: BudgetApprovalState = { boardId: null, canApprove: false, rows: [] };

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
  const state = await loadApproval(boardId, session.userId);
  return onlyPhaseId ? { ...state, rows: state.rows.filter((r) => r.phaseId === onlyPhaseId) } : state;
}

async function loadApproval(boardId: string, userId: string): Promise<BudgetApprovalState> {

  const [me, phases, estimates, budgets] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { canApproveBudget: true } }),
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.budgetEstimate.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true } }),
    prisma.budget.findMany({
      where: { phase: { boardId }, category: { in: ["LABOUR", "MATERIAL"] } },
      select: { phaseId: true, category: true, amount: true, note: true, approvedAt: true, approvedById: true },
    }),
  ]);
  const approverIds = [...new Set(budgets.map((b) => b.approvedById).filter((id): id is string => !!id))];
  const approvers = approverIds.length ? await prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(approvers.map((u) => [u.id, u.name]));

  return {
    boardId,
    canApprove: me?.canApproveBudget === true,
    rows: approvalRows(
      phases,
      estimates,
      budgets.map((b) => ({ ...b, approvedByName: b.approvedById ? (nameOf.get(b.approvedById) ?? null) : null }))
    ),
  };
}

/**
 * 核準:把估算變成核准預算。
 * - 人力:整個專案一次(所有階段),因為人力表是整個專案一張。
 * - 材料:一次一個階段(phaseId),因為樣機 BOM 是各階段各一份。
 * 只有預算核準人可以按;沒有估算的階段(人月都拿掉、BOM 清空了)會把那一格算出來的核准預算拿掉。
 */
export async function approveBudget(
  boardId: string,
  category: ApprovalCategory,
  phaseId?: string
): Promise<{ error?: string; approved?: number }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { canApproveBudget: true, name: true } });
  if (me?.canApproveBudget !== true) throw new UserError("只有預算核準人(總經理)可以核準預算");
  if (!(await canViewBudgetOn(boardId, session))) throw new UserError("找不到這個預算");
  if (category === "MATERIAL" && !phaseId) return { error: "材料預算要指定是哪個階段" };

  const phases = await prisma.budgetPhase.findMany({
    where: { boardId, ...(category === "MATERIAL" ? { id: phaseId } : {}) },
    select: { id: true, name: true },
  });
  if (phases.length === 0) return { error: "找不到這個階段" };
  const ids = phases.map((p) => p.id);

  const [estimates, budgets] = await Promise.all([
    prisma.budgetEstimate.findMany({ where: { phaseId: { in: ids }, category } }),
    prisma.budget.findMany({ where: { phaseId: { in: ids }, category }, select: { phaseId: true, amount: true, note: true } }),
  ]);
  const estimateOf = new Map(estimates.map((e) => [e.phaseId, e.amount]));
  const budgetOf = new Map(budgets.map((b) => [b.phaseId, b]));

  const now = new Date();
  const ops = [];
  const lines: string[] = [];
  for (const phase of phases) {
    const estimate = estimateOf.get(phase.id);
    const before = budgetOf.get(phase.id);
    if (estimate !== undefined) {
      if (before?.amount === estimate && before.note === PLAN_NOTE[category]) continue;
      ops.push(
        prisma.budget.upsert({
          where: { phaseId_category: { phaseId: phase.id, category } },
          create: { phaseId: phase.id, category, amount: estimate, note: PLAN_NOTE[category], approvedAt: now, approvedById: session.userId, createdById: session.userId },
          update: { amount: estimate, note: PLAN_NOTE[category], approvedAt: now, approvedById: session.userId },
        })
      );
      lines.push(`${phase.name} ${before?.amount ?? 0} → ${estimate}`);
    } else if (before?.note === PLAN_NOTE[category]) {
      // 估算沒了(人月都拿掉、BOM 清空),算出來的那一格核准預算也跟著拿掉。
      ops.push(prisma.budget.deleteMany({ where: { phaseId: phase.id, category } }));
      lines.push(`${phase.name} ${before.amount} → 0`);
    }
  }
  if (ops.length === 0) return { approved: 0 };
  await prisma.$transaction(ops);

  await logAudit("COST", session.userId, `${me.name} 核準${APPROVAL_LABEL[category]}預算(${lines.join(";")} 元)`, boardId);
  revalidatePath(`/boards/${boardId}`);
  return { approved: ops.length };
}
