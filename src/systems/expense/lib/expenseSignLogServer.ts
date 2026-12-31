/**
 * 簽核歷程的讀寫(ExpenseSignEvent)。只新增,不修改。
 * 有這個功能之前就送出的單沒有歷程:第一次再動它之前,用單上現有的內容與簽核紀錄補一份(ensure…History),
 * 不然退回重改時舊的簽核時間與備註就跟著關卡一起清掉了。
 */
import type { Prisma } from "@prisma/client";
import { loadCategoryInfo } from "@/shared/lib/expenseCategoryInfoServer";
import { normalizeLines, stepDisplayLabel } from "@/systems/expense/lib/expense";
import { normalizeBudgetLines } from "@/systems/expense/lib/expenseBudget";
import { budgetSnapshot, buildHistory, expenseSnapshot, type ExpenseSignAction, type SignEventDto, type SignSnapshot } from "@/systems/expense/lib/expenseSignLog";

export type SignTarget = { requestId: string } | { budgetRequestId: string };

type NewEvent = { action: ExpenseSignAction; stepLabel?: string; actorId: string | null; actorName: string; viaName?: string | null; note?: string; snapshot?: SignSnapshot; createdAt?: Date };

export async function recordSignEvent(db: Prisma.TransactionClient, target: SignTarget, event: NewEvent): Promise<void> {
  const { snapshot, ...rest } = event;
  await db.expenseSignEvent.create({ data: { ...target, ...rest, ...(snapshot ? { snapshot: snapshot as unknown as Prisma.InputJsonValue } : {}) } });
}

/** 費用申請現在的內容(送出當下記一份)。 */
export async function expenseSnapshotOf(db: Prisma.TransactionClient, requestId: string): Promise<SignSnapshot> {
  const r = await db.expenseRequest.findUniqueOrThrow({ where: { id: requestId }, include: { board: { select: { name: true } } } });
  const phase = r.phaseId ? await db.budgetPhase.findUnique({ where: { id: r.phaseId }, select: { name: true } }) : null;
  const info = (await loadCategoryInfo())[r.type];
  return expenseSnapshot({
    title: r.title,
    typeLabel: `${info.code} ${info.name}`,
    boardName: r.board.name,
    phaseName: phase?.name ?? null,
    lines: normalizeLines(r.lines),
    amount: r.amount,
    purpose: r.purpose,
    startDate: r.startDate,
    endDate: r.endDate,
    costDate: r.costDate,
    destination: r.destination,
    vendor: r.vendor,
  });
}

type OldStep = { order: number; kind: Parameters<typeof stepDisplayLabel>[0]["kind"]; label: string; decision: "APPROVED" | "REJECTED" | null; comment: string; decidedById: string | null; decidedAt: Date | null; viaName: string | null };

async function seed(
  db: Prisma.TransactionClient,
  target: SignTarget,
  request: { applicantId: string | null; submittedAt: Date; steps: OldStep[] },
  snapshot: SignSnapshot
): Promise<void> {
  const ids = [...new Set([...(request.applicantId ? [request.applicantId] : []), ...request.steps.flatMap((s) => (s.decidedById ? [s.decidedById] : []))])];
  const nameOf = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  await recordSignEvent(db, target, { action: "SUBMIT", actorId: request.applicantId, actorName: nameOf.get(request.applicantId ?? "") ?? "—", snapshot, createdAt: request.submittedAt });
  for (const s of [...request.steps].sort((a, b) => a.order - b.order)) {
    if (!s.decision) continue;
    await recordSignEvent(db, target, {
      action: s.decision === "APPROVED" ? "APPROVE" : "RETURN_APPLICANT",
      stepLabel: stepDisplayLabel(s),
      actorId: s.decidedById,
      actorName: nameOf.get(s.decidedById ?? "") ?? "(已刪除的帳號)",
      viaName: s.viaName,
      note: s.comment,
      createdAt: s.decidedAt ?? request.submittedAt,
    });
  }
}

export async function ensureExpenseHistory(db: Prisma.TransactionClient, requestId: string): Promise<void> {
  if (await db.expenseSignEvent.findFirst({ where: { requestId }, select: { id: true } })) return;
  const r = await db.expenseRequest.findUnique({ where: { id: requestId }, select: { applicantId: true, submittedAt: true, steps: true } });
  if (!r?.submittedAt) return;
  await seed(db, { requestId }, { ...r, submittedAt: r.submittedAt }, await expenseSnapshotOf(db, requestId));
}

export async function ensureBudgetHistory(db: Prisma.TransactionClient, budgetRequestId: string): Promise<void> {
  if (await db.expenseSignEvent.findFirst({ where: { budgetRequestId }, select: { id: true } })) return;
  const r = await db.expenseBudgetRequest.findUnique({ where: { id: budgetRequestId }, include: { steps: true } });
  if (!r) return;
  await seed(db, { budgetRequestId }, r, budgetSnapshot(normalizeBudgetLines(r.lines), r.total, r.note));
}

/** 幾張單的歷程,依單的 id 分組。 */
export async function loadSignHistory(db: Pick<Prisma.TransactionClient, "expenseSignEvent">, kind: "requestId" | "budgetRequestId", ids: string[]): Promise<Map<string, SignEventDto[]>> {
  const rows = ids.length ? await db.expenseSignEvent.findMany({ where: { [kind]: { in: ids } }, orderBy: { seq: "asc" } }) : [];
  return new Map(ids.map((id) => [id, buildHistory(rows.filter((r) => r[kind] === id))]));
}
