import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { buildBudgetLines, type BudgetLine } from "@/systems/expense/lib/expenseBudget";
import type { NreCategoryKey } from "@/lib/nre";
import { labourBreakdownForBoard } from "@/lib/labourBreakdown";

type Db = Pick<Prisma.TransactionClient, "budgetPhase" | "nreLine" | "budgetEstimate" | "budget">;

/** 讀這個專案目前的 NRE 報價、人力 / BOM 估算與核准預算,算出「這次要申請」的各列。 */
export async function loadBudgetLines(boardId: string, db: Db = prisma): Promise<{ lines: BudgetLine[]; skipped: { description: string; reason: string }[] }> {
  const [phases, nreLines, estimates, budgets, labourBreakdown] = await Promise.all([
    db.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    db.nreLine.findMany({ where: { boardId }, orderBy: [{ category: "asc" }, { order: "asc" }], select: { id: true, phaseId: true, category: true, description: true, vendor: true, amount: true, appliedAmount: true } }),
    db.budgetEstimate.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true } }),
    db.budget.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true, note: true } }),
    // 人力表各階段各單位的人月與金額(專案管理系統算的,跟人力估算同一份計算);唯讀,用全域連線讀。
    labourBreakdownForBoard(boardId),
  ]);
  return buildBudgetLines({
    phases,
    nreLines: nreLines.map((n) => ({ ...n, category: n.category as NreCategoryKey })),
    estimates,
    budgets: budgets.flatMap((b) => (b.phaseId ? [{ phaseId: b.phaseId, category: b.category, amount: b.amount, note: b.note }] : [])),
    labourBreakdown,
  });
}
