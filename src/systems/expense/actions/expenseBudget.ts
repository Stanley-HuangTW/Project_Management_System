"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { accessibleBoardWhere } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { notifyApproval } from "@/shared/lib/notify";
import { UserError } from "@/shared/lib/userError";
import { applyApprovedBudget } from "@/lib/budgetApply";
import {
  budgetLinesTotal,
  budgetSnapshotProblem,
  buildManualLines,
  formatBudgetNumber,
  manualSnapshotProblem,
  normalizeBudgetLines,
  type BudgetLine,
  type ManualCell,
  type ManualInput,
} from "@/systems/expense/lib/expenseBudget";
import { applyManualBudgetLines, loadBudgetLines, loadManualCells } from "@/systems/expense/lib/expenseBudgetServer";
import { allSuspended, canSignNow, currentStep, planSteps, progressText, stepDisplayLabel, type ExpenseRequestStatus, type ExpenseStepKind } from "@/systems/expense/lib/expense";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { viaNameOf } from "@/shared/lib/delegation";
import { asPickerUser } from "@/shared/lib/suspension";
import { buildExpenseBudgetWorkbook } from "@/systems/expense/lib/expenseBudgetWorkbook";
import { approvalRecipients, loadDefaultDefs, loadSignContext, notifySigners, nreRequesterProblem, pendingBudgetIdsFor, requireExpenseActor, resolveSteps } from "@/systems/expense/lib/expenseServer";
import type { ExpenseStepDto } from "@/systems/expense/actions/expense";

type Result = { error?: string };

export type ExpenseBudgetDto = {
  id: string;
  number: number;
  numberLabel: string;
  status: ExpenseRequestStatus;
  boardId: string;
  boardName: string;
  applicantName: string | null;
  note: string;
  lines: BudgetLine[];
  total: number;
  submittedAt: string;
  decidedAt: string | null;
  steps: ExpenseStepDto[];
  progress: string;
  canSign: boolean;
  /** 申請人(或管理者)可以撤回簽核中的。 */
  canCancel: boolean;
};

const include = { board: { select: { id: true, name: true } }, steps: { orderBy: { order: "asc" as const } } };

/** 看得到預算申請單:管理者、申請人、簽核的人。 */
function visibleWhere(viewer: { userId: string; role: string }) {
  if (viewer.role === "ADMIN") return {};
  return { OR: [{ applicantId: viewer.userId }, { steps: { some: { approverIds: { has: viewer.userId } } } }] };
}

async function toDtos(rows: Awaited<ReturnType<typeof prisma.expenseBudgetRequest.findMany<{ include: typeof include }>>>, viewer: { userId: string; role: string }): Promise<ExpenseBudgetDto[]> {
  const ids = [...new Set(rows.flatMap((r) => [...(r.applicantId ? [r.applicantId] : []), ...r.steps.flatMap((s) => [...s.approverIds, ...(s.decidedById ? [s.decidedById] : [])])]))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, suspendedAt: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const approverNameOf = new Map(users.map((u) => [u.id, asPickerUser(u).name]));
  const signContext = await loadSignContext(viewer.userId);
  return rows.map((r) => {
    const steps: ExpenseStepDto[] = r.steps.map((s) => ({
      order: s.order,
      kind: s.kind as ExpenseStepKind,
      kindLabel: stepDisplayLabel(s),
      label: s.label,
      approverIds: s.approverIds,
      approverNames: s.approverIds.map((id) => approverNameOf.get(id) ?? "(已刪除的帳號)"),
      decision: s.decision,
      comment: s.comment,
      decidedByName: s.decidedById ? (nameOf.get(s.decidedById) ?? "(已刪除的帳號)") : null,
      decidedAt: s.decidedAt?.toISOString() ?? null,
      viaName: s.viaName,
    }));
    const status = r.status as ExpenseRequestStatus;
    const mine = r.applicantId === viewer.userId;
    return {
      id: r.id,
      number: r.number,
      numberLabel: formatBudgetNumber(r.number),
      status,
      boardId: r.boardId,
      boardName: r.board.name,
      applicantName: r.applicantId ? (nameOf.get(r.applicantId) ?? null) : null,
      note: r.note,
      lines: normalizeBudgetLines(r.lines),
      total: r.total,
      submittedAt: r.submittedAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      steps,
      progress: progressText(steps, status),
      canSign: canSignNow(steps, status, signContext, r.applicantId),
      canCancel: (mine || viewer.role === "ADMIN") && status === "PENDING",
    };
  });
}

export async function listExpenseBudgetRequests(scope: "mine" | "all" = "mine"): Promise<ExpenseBudgetDto[]> {
  const session = await requireExpenseActor();
  if (scope === "all" && session.role !== "ADMIN") throw new UserError("權限不足:只有管理者可以看所有人的預算申請");
  const rows = await prisma.expenseBudgetRequest.findMany({
    // "mine" = 跟我有關的:我申請的、輪到我簽(或簽過)的。
    where: scope === "all" ? {} : visibleWhere(session),
    orderBy: { number: "desc" },
    include,
    take: 200,
  });
  return toDtos(rows, session);
}

export async function getExpenseBudgetRequest(id: string): Promise<ExpenseBudgetDto | null> {
  const session = await requireExpenseActor();
  const row = await prisma.expenseBudgetRequest.findFirst({ where: { id, ...visibleWhere(session) }, include });
  return row ? (await toDtos([row], session))[0] : null;
}

/**
 * 匯出一張預算申請單成 Excel(橫向 A4 一頁寬,印出來請主管紙筆簽核)。跟畫面一樣只有看得到這張單的人(管理者、申請人、簽核的人)能匯出。
 */
export async function exportExpenseBudgetRequest(id: string): Promise<{ filename: string; base64: string } | { error: string }> {
  const request = await getExpenseBudgetRequest(id);
  if (!request) return { error: "找不到這張預算申請單,或你沒有權限" };
  const buffer = await buildExpenseBudgetWorkbook({
    numberLabel: request.numberLabel,
    boardName: request.boardName,
    applicantName: request.applicantName,
    status: request.status,
    note: request.note,
    submittedAt: request.submittedAt,
    lines: request.lines,
    steps: request.steps,
    exportedOn: taipeiTodayIso(),
  });
  const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
  return { filename: `${request.numberLabel}-${safe(request.boardName)}.xlsx`, base64: buffer.toString("base64") };
}

/** 輪到我簽的預算申請單。 */
export async function listMyPendingBudgetSignatures(): Promise<ExpenseBudgetDto[]> {
  const session = await requireExpenseActor();
  const rows = await prisma.expenseBudgetRequest.findMany({
    where: { id: { in: await pendingBudgetIdsFor(session.userId) } },
    orderBy: { submittedAt: "asc" },
    include,
  });
  return (await toDtos(rows, session)).filter((d) => d.canSign);
}

/** 我可以提專案預算申請的專案:自己擔任 PMD / Project Leader 的(管理者是所有看得到的專案)。 */
export async function listBudgetRequestableBoards(): Promise<{ id: string; name: string }[]> {
  const session = await requireExpenseActor();
  const where: Prisma.BoardWhereInput = { ...accessibleBoardWhere(session), deletedAt: null };
  if (session.role !== "ADMIN") {
    const held = await prisma.groupRoleAssignment.findMany({ where: { userId: session.userId, role: { in: ["PMD", "TEAM_LEADER"] } }, select: { group: { select: { boardId: true } } } });
    where.id = { in: [...new Set(held.map((h) => h.group.boardId))] };
  }
  return prisma.board.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export type ExpenseBudgetDraft = {
  boardId: string;
  boardName: string;
  lines: BudgetLine[];
  skipped: { description: string; reason: string }[];
  /** 手動設定用:每個階段「差旅」「其他」目前的核准預算。 */
  manualCells: ManualCell[];
  total: number;
  /** 預告簽核順序(每一關的名稱)。 */
  flow: string[];
  /** 送不出去的原因。 */
  problems: string[];
};

/**
 * 專案預算申請單的預覽:伺服器端重新讀這個專案的 NRE 報價、人力表與 BOM 估算,跟已核准的預算比,
 * 列出這次要申請的各列。只有這個專案的 PMD / Project Leader(或管理者)、看得到預算金額的人才能用。
 */
/**
 * 同一個專案同一時間只能有一張簽核中的預算申請:兩張單的內容會是同一批 NRE 報價 / 人力 / BOM 估算,
 * 不然老闆會對同一筆資訊簽兩次、核准時又互相擋下。要重新申請,先等那一張簽完或撤回。
 */
async function pendingRequestProblem(boardId: string, db: Pick<Prisma.TransactionClient, "expenseBudgetRequest"> = prisma): Promise<string | null> {
  const pending = await db.expenseBudgetRequest.findFirst({ where: { boardId, status: "PENDING" }, orderBy: { number: "asc" }, select: { number: true } });
  return pending ? `這個專案已經有一張簽核中的預算申請 ${formatBudgetNumber(pending.number)},同一筆資訊不能重複申請。請等它簽完,或先撤回再重新送出。` : null;
}

export async function getExpenseBudgetDraft(boardId: string): Promise<{ draft?: ExpenseBudgetDraft; error?: string }> {
  const session = await requireExpenseActor();
  const board = await prisma.board.findFirst({ where: { id: boardId, ...accessibleBoardWhere(session) }, select: { id: true, name: true } });
  if (!board) return { error: "找不到這個專案,或你沒有權限" };
  const problem = await nreRequesterProblem(session, boardId);
  if (problem) return { error: problem.replace("從 NRE 報價單提出申請", "提出專案預算申請") };
  const [{ lines, skipped }, defs, manualCells] = await Promise.all([loadBudgetLines(boardId), loadDefaultDefs(), loadManualCells(boardId)]);
  const total = budgetLinesTotal(lines);
  const plan = planSteps({ steps: await resolveSteps(defs, { boardId, groupId: null, applicantId: session.userId }), amount: Math.max(total, 0), applicantId: session.userId });
  const pending = await pendingRequestProblem(boardId);
  return { draft: { boardId, boardName: board.name, lines, skipped, manualCells, total, flow: plan.steps.map((s) => s.label), problems: [...(pending ? [pending] : []), ...plan.problems] } };
}

/** 核准時把快照帶入核准預算(同一個 transaction):快照跟現況不一樣就擋下,請申請人重新送出。 */
async function applyBudget(tx: Prisma.TransactionClient, req: { boardId: string; number: number; lines: unknown }, approvedById: string): Promise<void> {
  const snapshot = normalizeBudgetLines(req.lines);
  const live = await loadBudgetLines(req.boardId, tx);
  const problem = budgetSnapshotProblem(snapshot, live.lines) ?? manualSnapshotProblem(snapshot, await loadManualCells(req.boardId, tx));
  if (problem) throw new UserError(problem);
  await applyApprovedBudget(tx, req.boardId, {
    nreLineIds: snapshot.flatMap((l) => (l.source === "NRE" && l.nreLineId ? [l.nreLineId] : [])),
    includeLabourEstimate: snapshot.some((l) => l.source === "LABOUR"),
    includeMaterialEstimate: snapshot.some((l) => l.source === "MATERIAL"),
    approvedById,
  });
  // 手動設定的列(差旅、其他):把那一階段那一類的核准預算設成申請的金額(0 就拿掉)。
  await applyManualBudgetLines(tx, snapshot, formatBudgetNumber(req.number), approvedById);
}

/** 送出專案預算申請單:依預設簽核流程逐關簽核,最後一關核准就帶入核准預算。 */
export async function submitExpenseBudgetRequest(boardId: string, note: string, manual: ManualInput[] = []): Promise<Result & { id?: string }> {
  const session = await requireExpenseActor();
  const text = note.trim();
  if (text.length > 4000) return { error: "說明太長了(上限 4000 字)" };
  const board = await prisma.board.findFirst({ where: { id: boardId, ...accessibleBoardWhere(session) }, select: { id: true, name: true } });
  if (!board) return { error: "找不到這個專案,或你沒有權限" };
  const denied = await nreRequesterProblem(session, boardId);
  if (denied) return { error: denied.replace("從 NRE 報價單提出申請", "提出專案預算申請") };
  const already = await pendingRequestProblem(boardId);
  if (already) return { error: already };

  const auto = await loadBudgetLines(boardId);
  // 手動設定:階段 / 類別 / 金額都在伺服器端對照現況檢查,不信畫面送來的「之前已核准」。
  const built = buildManualLines(Array.isArray(manual) ? manual : [], await loadManualCells(boardId));
  if ("error" in built) return { error: built.error };
  const lines = [...auto.lines, ...built.lines];
  if (lines.length === 0) return { error: "目前沒有需要申請的內容:NRE 報價、人力表與 BOM 的估算都已經核准了" };
  const total = budgetLinesTotal(lines);
  const defs = await loadDefaultDefs();
  const plan = planSteps({ steps: await resolveSteps(defs, { boardId, groupId: null, applicantId: session.userId }), amount: Math.max(total, 0), applicantId: session.userId });
  if (plan.problems.length > 0) return { error: plan.problems.join("\n") };

  const status: ExpenseRequestStatus = plan.steps.length === 0 ? "APPROVED" : "PENDING";
  let created: { id: string; number: number };
  try {
    created = await prisma.$transaction(
      async (tx) => {
        // 送出的同時別人也送了:在 transaction 裡再擋一次(同一個專案的兩次送出不會都成功)。
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"expense-budget:" + boardId}))`;
        const dup = await pendingRequestProblem(boardId, tx);
        if (dup) throw new UserError(dup);
        const row = await tx.expenseBudgetRequest.create({
          data: {
            status,
            boardId,
            applicantId: session.userId,
            note: text,
            lines: lines as unknown as Prisma.InputJsonValue,
            total,
            decidedAt: status === "APPROVED" ? new Date() : null,
            steps: { create: plan.steps.map((s) => ({ order: s.order, kind: s.kind, label: s.label, approverIds: s.approverIds })) },
          },
          select: { id: true, number: true, boardId: true, lines: true },
        });
        if (status === "APPROVED") await applyBudget(tx, row, session.userId);
        return { id: row.id, number: row.number };
      },
      { timeout: 30_000 }
    );
  } catch (err) {
    if (err instanceof UserError) return { error: err.message };
    throw err;
  }
  const label = `${formatBudgetNumber(created.number)}(${board.name})`;
  await logAudit("APPROVAL", session.userId, `送出專案預算申請 ${label}:${lines.length} 列,增減合計 ${total} 元,${status === "APPROVED" ? "不需要簽核,直接核准並帶入預算" : `共 ${plan.steps.length} 關`}`, boardId);
  if (plan.steps[0]) {
    await notifySigners({
      userIds: await approvalRecipients(plan.steps[0].approverIds, session.userId),
      actorId: session.userId,
      message: `${session.name}送出專案預算申請 ${label}(增減 ${total.toLocaleString("zh-TW")} 元),等你簽核`,
      link: `/expense/budget/${created.id}`,
    });
  }
  revalidatePath("/expense/budget");
  revalidatePath("/expense/approvals");
  if (status === "APPROVED") revalidatePath("/dashboard");
  return { id: created.id };
}

/** 輪到我的那一關:核准或退回(退回要寫原因)。最後一關核准 = 同一步把這張單帶入專案的核准預算。 */
export async function decideExpenseBudgetRequest(id: string, decision: "APPROVED" | "REJECTED", comment = ""): Promise<Result> {
  const session = await requireExpenseActor();
  const reason = comment.trim();
  if (decision === "REJECTED" && !reason) return { error: "退回要寫原因,申請人才知道要補什麼" };
  if (reason.length > 4000) return { error: "內容太長了(上限 4000 字)" };

  const signContext = await loadSignContext(session.userId);
  let standIn = false;
  let result: Result & { req?: { number: number; boardId: string; boardName: string; applicantId: string | null; total: number }; next?: string[]; done?: "APPROVED" | "REJECTED" };
  try {
    result = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ExpenseBudgetRequest" WHERE id = ${id} FOR UPDATE`;
        const req = await tx.expenseBudgetRequest.findUnique({ where: { id }, include: { board: { select: { name: true } }, steps: { orderBy: { order: "asc" } } } });
        if (!req) return { error: "找不到這張預算申請單" };
        if (!canSignNow(req.steps, req.status as ExpenseRequestStatus, signContext, req.applicantId)) return { error: "現在還沒輪到你簽,或這張已經處理過了" };
        const step = currentStep(req.steps)!;
        standIn = allSuspended(step.approverIds, signContext.suspended) && !step.approverIds.includes(session.userId);
        const info = { number: req.number, boardId: req.boardId, boardName: req.board.name, applicantId: req.applicantId, total: req.total };
        await tx.expenseBudgetStep.update({ where: { id: step.id }, data: { decision, comment: reason, viaName: viaNameOf(session), decidedById: session.userId, decidedAt: new Date() } });
        if (decision === "REJECTED") {
          await tx.expenseBudgetRequest.update({ where: { id }, data: { status: "REJECTED", decidedAt: new Date() } });
          return { req: info, done: "REJECTED" as const };
        }
        const next = req.steps.find((s) => s.order > step.order && s.decision === null);
        if (!next) {
          await applyBudget(tx, req, session.userId);
          await tx.expenseBudgetRequest.update({ where: { id }, data: { status: "APPROVED", decidedAt: new Date() } });
          return { req: info, done: "APPROVED" as const };
        }
        return { req: info, next: next.approverIds };
      },
      { timeout: 30_000 }
    );
  } catch (err) {
    if (err instanceof UserError) return { error: err.message };
    throw err;
  }
  if (result.error || !result.req) return { error: result.error };
  const label = `${formatBudgetNumber(result.req.number)}(${result.req.boardName})`;
  await logAudit(
    "APPROVAL",
    session.userId,
    `${decision === "APPROVED" ? "核准" : "退回"}專案預算申請 ${label}${standIn ? "(原簽核人帳號停用,管理者代簽)" : ""}${reason ? `:${reason}` : ""}${result.done === "APPROVED" ? ",已帶入專案的核准預算" : ""}`,
    result.req.boardId
  );
  if (result.next) {
    await notifySigners({ userIds: await approvalRecipients(result.next, result.req?.applicantId ?? null), actorId: session.userId, message: `專案預算申請 ${label} 輪到你簽核`, link: `/expense/budget/${id}` });
  } else if (result.done && result.req.applicantId) {
    await notifyApproval({
      userIds: [result.req.applicantId],
      actorId: session.userId,
      message: result.done === "APPROVED" ? `你的專案預算申請 ${label} 已核准,已帶入專案的核准預算` : `你的專案預算申請 ${label} 被${session.name}退回:${reason}`,
      link: `/expense/budget/${id}`,
    });
  }
  revalidatePath("/expense/budget");
  revalidatePath(`/expense/budget/${id}`);
  revalidatePath("/expense/approvals");
  if (result.done === "APPROVED") revalidatePath("/dashboard");
  return {};
}

export async function cancelExpenseBudgetRequest(id: string): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseBudgetRequest.findUnique({ where: { id }, select: { applicantId: true, status: true, number: true, boardId: true } });
  if (!req) return { error: "找不到這張預算申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以撤回" };
  if (req.status !== "PENDING") return { error: "只有簽核中的預算申請可以撤回" };
  await prisma.expenseBudgetRequest.update({ where: { id }, data: { status: "CANCELED", decidedAt: new Date() } });
  await logAudit("APPROVAL", session.userId, `撤回專案預算申請 ${formatBudgetNumber(req.number)}`, req.boardId);
  revalidatePath("/expense/budget");
  revalidatePath(`/expense/budget/${id}`);
  revalidatePath("/expense/approvals");
  return {};
}
