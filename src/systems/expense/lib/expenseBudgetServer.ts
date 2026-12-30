import type { CostCategory, Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import {
  ADDITION_CATEGORIES,
  additionLayer,
  additionsFromRequests,
  buildBudgetLines,
  budgetSnapshotProblem,
  formatBudgetNumber,
  manualCategoryOfLabel,
  manualSnapshotProblem,
  MANUAL_BUDGET_CATEGORIES,
  normalizeBudgetLines,
  type ApprovedCell,
  type BudgetLine,
  type CellAmount,
  type ManualCell,
} from "@/systems/expense/lib/expenseBudget";
import type { NreCategoryKey } from "@/lib/nre";
import { labourBreakdownForBoard } from "@/lib/labourBreakdown";
import { applyApprovedBudget } from "@/lib/budgetApply";
import { UserError } from "@/shared/lib/userError";

type Db = Pick<Prisma.TransactionClient, "budgetPhase" | "nreLine" | "budgetEstimate" | "budget" | "expenseBudgetRequest">;

/** 這個專案之前核准過的追加預算(每一格的合計)。excludeId:正在核准的那一張不算「之前」。 */
export async function loadApprovedAdditions(boardId: string, db: Pick<Prisma.TransactionClient, "expenseBudgetRequest"> = prisma, excludeId?: string): Promise<CellAmount[]> {
  const rows = await db.expenseBudgetRequest.findMany({
    where: { boardId, status: "APPROVED", ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { lines: true },
  });
  return additionsFromRequests(rows);
}

/** 讀這個專案目前的 NRE 報價、人力 / BOM 估算與核准預算,算出「這次要申請」的各列。 */
export async function loadBudgetLines(boardId: string, db: Db = prisma, excludeId?: string): Promise<{ lines: BudgetLine[]; skipped: { description: string; reason: string }[] }> {
  const [phases, nreLines, estimates, budgets, labourBreakdown, additions] = await Promise.all([
    db.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    db.nreLine.findMany({ where: { boardId }, orderBy: [{ category: "asc" }, { order: "asc" }], select: { id: true, phaseId: true, category: true, description: true, vendor: true, amount: true, appliedAmount: true, subject: true, subItem: { select: { name: true } } } }),
    db.budgetEstimate.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true } }),
    db.budget.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true, note: true } }),
    // 人力表各階段各單位的人月與金額(專案管理系統算的,跟人力估算同一份計算);唯讀,用全域連線讀。
    labourBreakdownForBoard(boardId),
    loadApprovedAdditions(boardId, db, excludeId),
  ]);
  return buildBudgetLines({
    phases,
    nreLines: nreLines.map(({ subItem, ...n }) => ({ ...n, category: n.category as NreCategoryKey, subItemName: subItem?.name ?? null })),
    estimates,
    budgets: budgets.flatMap((b) => (b.phaseId ? [{ phaseId: b.phaseId, category: b.category, amount: b.amount, note: b.note }] : [])),
    labourBreakdown,
    additions,
  });
}

/** 這個專案每個階段、每個可追加類別目前的核准預算。 */
export async function loadApprovedCells(boardId: string, db: Pick<Prisma.TransactionClient, "budgetPhase" | "budget"> = prisma): Promise<ApprovedCell[]> {
  const [phases, budgets] = await Promise.all([
    db.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    db.budget.findMany({ where: { phase: { boardId } }, select: { phaseId: true, category: true, amount: true } }),
  ]);
  return phases.flatMap((p) =>
    ADDITION_CATEGORIES.map(({ category }) => ({ phaseId: p.id, phaseName: p.name, category, current: budgets.find((b) => b.phaseId === p.id && b.category === category)?.amount ?? 0 }))
  );
}

/**
 * 預算申請單核准時把快照帶入核准預算(在呼叫端的 transaction 裡):快照跟現況不一樣就擋下,請申請人重新送出。
 * 之前核准的追加先從各格拿掉、帶入完再加回去,重算估算才不會把它蓋掉。
 */
export async function applyBudgetRequest(tx: Prisma.TransactionClient, req: { id: string; boardId: string; number: number; lines: unknown }, approvedById: string): Promise<void> {
  const snapshot = normalizeBudgetLines(req.lines);
  const live = await loadBudgetLines(req.boardId, tx, req.id);
  const problem = budgetSnapshotProblem(snapshot, live.lines) ?? manualSnapshotProblem(snapshot, await loadManualCells(req.boardId, tx));
  if (problem) throw new UserError(problem);

  const budgets = await tx.budget.findMany({ where: { phase: { boardId: req.boardId } }, select: { phaseId: true, category: true, amount: true, note: true } });
  const layer = additionLayer(
    budgets.flatMap((b) => (b.phaseId ? [{ phaseId: b.phaseId, category: b.category, amount: b.amount }] : [])),
    await loadApprovedAdditions(req.boardId, tx, req.id)
  ).map((a) => ({ ...a, category: a.category as CostCategory, note: budgets.find((b) => b.phaseId === a.phaseId && b.category === a.category)?.note ?? null }));
  for (const a of layer) {
    await tx.budget.update({ where: { phaseId_category: { phaseId: a.phaseId, category: a.category } }, data: { amount: { decrement: a.amount } } });
  }
  await applyApprovedBudget(tx, req.boardId, {
    nreLineIds: snapshot.flatMap((l) => (l.source === "NRE" && l.nreLineId ? [l.nreLineId] : [])),
    includeLabourEstimate: snapshot.some((l) => l.source === "LABOUR"),
    includeMaterialEstimate: snapshot.some((l) => l.source === "MATERIAL"),
    approvedById,
  });
  for (const a of layer) {
    await tx.budget.upsert({
      where: { phaseId_category: { phaseId: a.phaseId, category: a.category } },
      create: { phaseId: a.phaseId, category: a.category, amount: a.amount, note: a.note, approvedAt: new Date(), approvedById, createdById: approvedById },
      update: { amount: { increment: a.amount } },
    });
  }
  // 手動設定(差旅、其他)與這次的追加:在上面的結果上加減。
  await applyManualBudgetLines(tx, snapshot, formatBudgetNumber(req.number), approvedById);
}

/** 這個專案每個階段「差旅」與「其他」目前的核准預算(預算申請單手動設定用)。 */
export async function loadManualCells(boardId: string, db: Db = prisma): Promise<ManualCell[]> {
  const [phases, budgets] = await Promise.all([
    db.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    db.budget.findMany({ where: { phase: { boardId }, category: { in: [...MANUAL_BUDGET_CATEGORIES] } }, select: { phaseId: true, category: true, amount: true } }),
  ]);
  return phases.flatMap((p) =>
    MANUAL_BUDGET_CATEGORIES.map((category) => ({ phaseId: p.id, phaseName: p.name, category, current: budgets.find((b) => b.phaseId === p.id && b.category === category)?.amount ?? 0 }))
  );
}

/**
 * 預算申請單核准時,把手動設定(差旅、其他)與追加的列寫進核准預算:那一階段那一類的核准預算加上這一列的增減(金額 − 之前已核准);
 * 同一張單的 NRE 報價可能剛帶進同一格(applyApprovedBudget 先跑),整格蓋掉的話核准結果會比簽核單上的合計少。
 * 沒有 NRE 時結果就是申請的金額;算出來是 0 就拿掉。在呼叫端的 transaction 裡跑,任何一步丟例外整張就 rollback。
 */
export async function applyManualBudgetLines(
  tx: Pick<Prisma.TransactionClient, "budget">,
  lines: BudgetLine[],
  budgetNumberLabel: string,
  approvedById: string
): Promise<void> {
  const approvedAt = new Date();
  for (const l of lines.filter((x) => x.source === "MANUAL" || x.source === "ADDITION")) {
    const category = l.category ?? manualCategoryOfLabel(l.label) ?? "OTHER";
    const where = { phaseId_category: { phaseId: l.phaseId, category } };
    const existing = await tx.budget.findUnique({ where, select: { amount: true, note: true } });
    const amount = (existing?.amount ?? 0) + l.amount - l.previous;
    if (amount <= 0) {
      await tx.budget.deleteMany({ where: { phaseId: l.phaseId, category } });
      continue;
    }
    // 追加保留原本的備註(「由 BOM 表計算」那類字樣是系統認那一格的依據)。
    const note = l.source === "ADDITION" ? (existing?.note ?? `由預算申請單 ${budgetNumberLabel} 追加`) : `由預算申請單 ${budgetNumberLabel} 手動設定`;
    await tx.budget.upsert({
      where,
      create: { phaseId: l.phaseId, category, amount, note, approvedAt, approvedById, createdById: approvedById },
      update: { amount, note, approvedAt, approvedById },
    });
  }
}

type PhaseDb = Pick<Prisma.TransactionClient, "budgetPhase" | "budget" | "item" | "commitment" | "expense">;

export type PhaseBudgetNumbers = {
  phaseName: string;
  /** 這個階段有沒有對應到看板上的工作項:沒有的話,實際花費與已承諾歸不到這個階段(只有核准預算)。 */
  linked: boolean;
  /** 各費用類別(不含人力)的核准預算、已承諾(未結清)、已發生。 */
  rows: Record<string, { budget: number; committed: number; spent: number }>;
};

/**
 * 某個預算階段各費用類別的核准預算、已核准・尚未發生(已承諾)、已發生。花費記在看板的工作項上,
 * 階段的花費 = 階段對應的工作項與它底下所有工作項的帳(跟專案管理系統預算頁的階段預算同一個算法)。
 */
export async function loadPhaseBudgetNumbers(boardId: string, phaseId: string, db: PhaseDb = prisma): Promise<PhaseBudgetNumbers | null> {
  const phase = await db.budgetPhase.findFirst({ where: { id: phaseId, boardId }, select: { name: true, itemId: true } });
  if (!phase) return null;
  const rows: PhaseBudgetNumbers["rows"] = {};
  const row = (category: string) => (rows[category] ??= { budget: 0, committed: 0, spent: 0 });
  const budgets = await db.budget.findMany({ where: { phaseId, category: { not: "LABOUR" } }, select: { category: true, amount: true } });
  for (const b of budgets) row(b.category).budget += b.amount;

  if (phase.itemId) {
    const items = await db.item.findMany({ where: { boardId, deletedAt: null }, select: { id: true, parentId: true } });
    const children = new Map<string, string[]>();
    for (const i of items) if (i.parentId) children.set(i.parentId, [...(children.get(i.parentId) ?? []), i.id]);
    const ids = new Set<string>([phase.itemId]);
    for (const id of ids) for (const c of children.get(id) ?? []) ids.add(c);
    const [commitments, expenses] = await Promise.all([
      db.commitment.findMany({ where: { itemId: { in: [...ids] }, settled: false, category: { not: "LABOUR" } }, select: { category: true, amount: true } }),
      db.expense.findMany({ where: { itemId: { in: [...ids] }, category: { not: "LABOUR" } }, select: { category: true, amount: true } }),
    ]);
    for (const c of commitments) row(c.category).committed += c.amount;
    for (const e of expenses) row(e.category).spent += e.amount;
  }
  return { phaseName: phase.name, linked: !!phase.itemId, rows };
}
