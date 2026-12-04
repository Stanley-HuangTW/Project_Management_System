"use server";

import { revalidatePath } from "next/cache";
import type { CostCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessibleBoardWhere, requireBoardAccess } from "@/lib/boardAccess";
import { logAudit } from "@/lib/activityLog";
import { notifyApproval } from "@/lib/notify";
import { UserError } from "@/lib/userError";
import {
  EXPENSE_STEP_LABELS,
  EXPENSE_TYPES,
  EXPENSE_TYPE_CATEGORY,
  EXPENSE_TYPE_LABELS,
  canSignNow,
  currentStep,
  formatExpenseNumber,
  normalizeSteps,
  planSteps,
  progressText,
  validateExpenseInput,
  type ExpenseDraftInput,
  type ExpenseRequestStatus,
  type ExpenseRequestType,
  type ExpenseStepKind,
  type ExpenseTypeSetting,
} from "@/lib/expense";
import {
  loadGmUserId,
  loadStepHolders,
  loadTypeSettings,
  pendingExpenseIdsFor,
  requireExpenseActor,
  requireExpenseAdmin,
} from "@/lib/expenseServer";

type Result = { error?: string };

export type ExpenseStepDto = {
  order: number;
  kind: ExpenseStepKind;
  kindLabel: string;
  approverIds: string[];
  approverNames: string[];
  decision: "APPROVED" | "REJECTED" | null;
  comment: string;
  decidedByName: string | null;
  decidedAt: string | null;
};

export type ExpenseRequestDto = {
  id: string;
  number: number;
  numberLabel: string;
  type: ExpenseRequestType;
  typeLabel: string;
  status: ExpenseRequestStatus;
  title: string;
  purpose: string;
  boardId: string;
  boardName: string;
  groupId: string | null;
  groupName: string | null;
  itemId: string | null;
  itemName: string | null;
  category: CostCategory;
  amount: number;
  startDate: string | null;
  endDate: string | null;
  costDate: string;
  destination: string | null;
  vendor: string | null;
  applicantId: string | null;
  applicantName: string | null;
  createdAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
  steps: ExpenseStepDto[];
  /** 「PM 已簽 → PL 簽核中 → …」。 */
  progress: string;
  /** 看的這個人現在能簽(核准 / 退回)。 */
  canSign: boolean;
  /** 申請人可以修改(草稿、被退回的)。 */
  canEdit: boolean;
  /** 申請人(或管理者)可以撤回進行中的。 */
  canCancel: boolean;
  /** 申請人(或管理者)可以刪除(草稿、已退回、已撤回)。 */
  canDelete: boolean;
};

const requestInclude = {
  applicant: { select: { id: true, name: true } },
  board: { select: { id: true, name: true } },
  group: { select: { id: true, name: true } },
  item: { select: { id: true, name: true } },
  steps: { orderBy: { order: "asc" as const }, include: { decidedBy: { select: { name: true } } } },
};

async function toDtos(
  rows: Awaited<ReturnType<typeof prisma.expenseRequest.findMany<{ include: typeof requestInclude }>>>,
  viewer: { userId: string; role: string }
): Promise<ExpenseRequestDto[]> {
  const ids = [...new Set(rows.flatMap((r) => r.steps.flatMap((s) => s.approverIds)))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const isAdmin = viewer.role === "ADMIN";
  return rows.map((r) => {
    const steps: ExpenseStepDto[] = r.steps.map((s) => ({
      order: s.order,
      kind: s.kind,
      kindLabel: EXPENSE_STEP_LABELS[s.kind],
      approverIds: s.approverIds,
      approverNames: s.approverIds.map((id) => nameOf.get(id) ?? "(已刪除的帳號)"),
      decision: s.decision,
      comment: s.comment,
      decidedByName: s.decidedBy?.name ?? null,
      decidedAt: s.decidedAt?.toISOString() ?? null,
    }));
    const mine = r.applicantId === viewer.userId;
    const status = r.status as ExpenseRequestStatus;
    return {
      id: r.id,
      number: r.number,
      numberLabel: formatExpenseNumber(r.number),
      type: r.type,
      typeLabel: EXPENSE_TYPE_LABELS[r.type],
      status,
      title: r.title,
      purpose: r.purpose,
      boardId: r.boardId,
      boardName: r.board.name,
      groupId: r.groupId,
      groupName: r.group?.name ?? null,
      itemId: r.itemId,
      itemName: r.item?.name ?? null,
      category: r.category,
      amount: r.amount,
      startDate: r.startDate,
      endDate: r.endDate,
      costDate: r.costDate,
      destination: r.destination,
      vendor: r.vendor,
      applicantId: r.applicantId,
      applicantName: r.applicant?.name ?? null,
      createdAt: r.createdAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      steps,
      progress: progressText(steps, status),
      canSign: canSignNow(steps, status, viewer.userId),
      canEdit: mine && (status === "DRAFT" || status === "REJECTED"),
      canCancel: (mine || isAdmin) && status === "PENDING",
      canDelete: (mine || isAdmin) && (status === "DRAFT" || status === "REJECTED" || status === "CANCELED"),
    };
  });
}

/** 我看得到的:自己申請的、輪到或曾經輪到我簽的、管理者看全部。 */
function visibleWhere(viewer: { userId: string; role: string }) {
  if (viewer.role === "ADMIN") return {};
  return { OR: [{ applicantId: viewer.userId }, { steps: { some: { approverIds: { has: viewer.userId } } } }] };
}

/** scope = "mine":我申請的;"all":所有人的(只有管理者)。 */
export async function listExpenseRequests(scope: "mine" | "all" = "mine"): Promise<ExpenseRequestDto[]> {
  const session = await requireExpenseActor();
  if (scope === "all" && session.role !== "ADMIN") throw new UserError("權限不足:只有管理者可以看所有人的申請");
  const rows = await prisma.expenseRequest.findMany({
    where: scope === "all" ? {} : { applicantId: session.userId },
    orderBy: { number: "desc" },
    include: requestInclude,
    take: 500,
  });
  return toDtos(rows, session);
}

export async function getExpenseRequest(id: string): Promise<ExpenseRequestDto | null> {
  const session = await requireExpenseActor();
  const row = await prisma.expenseRequest.findFirst({ where: { id, ...visibleWhere(session) }, include: requestInclude });
  if (!row) return null;
  return (await toDtos([row], session))[0];
}

/** 輪到我簽的申請單。 */
export async function listMyPendingExpenseSignatures(): Promise<ExpenseRequestDto[]> {
  const session = await requireExpenseActor();
  const ids = await pendingExpenseIdsFor(session.userId);
  if (ids.length === 0) return [];
  const rows = await prisma.expenseRequest.findMany({ where: { id: { in: ids } }, orderBy: { submittedAt: "asc" }, include: requestInclude });
  return toDtos(rows, session);
}

export type ExpenseFormContext = {
  boards: { id: string; name: string; groups: { id: string; name: string }[] }[];
  /** 每一種申請要簽哪些關、總經理門檻:表單上預告簽核流程用。 */
  settings: Record<ExpenseRequestType, ExpenseTypeSetting>;
};

/** 新增申請時能選的專案(自己看得到的看板)與它們的階段(分組)。 */
export async function getExpenseFormContext(): Promise<ExpenseFormContext> {
  const session = await requireExpenseActor();
  const [boards, settings] = await Promise.all([
    prisma.board.findMany({
      where: accessibleBoardWhere(session),
      orderBy: { name: "asc" },
      select: { id: true, name: true, groups: { orderBy: { order: "asc" }, select: { id: true, name: true } } },
    }),
    loadTypeSettings(),
  ]);
  return { boards, settings };
}

function clean(input: ExpenseDraftInput): ExpenseDraftInput {
  const t = (v: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    ...input,
    title: input.title.trim(),
    purpose: input.purpose.trim(),
    groupId: input.groupId || null,
    itemId: input.itemId || null,
    startDate: t(input.startDate),
    endDate: t(input.endDate),
    destination: t(input.destination),
    vendor: t(input.vendor),
    amount: Math.round(Number(input.amount)),
  };
}

/** 存草稿:新增(id = null)或修改自己的草稿 / 被退回的申請(被退回的改過就變回草稿,簽核重來)。 */
export async function saveExpenseDraft(id: string | null, raw: ExpenseDraftInput): Promise<Result & { id?: string }> {
  const session = await requireExpenseActor();
  const input = clean(raw);
  const invalid = validateExpenseInput(input);
  if (invalid) return { error: invalid };
  await requireBoardAccess(input.boardId, session);
  if (input.groupId) {
    const group = await prisma.group.findFirst({ where: { id: input.groupId, boardId: input.boardId }, select: { id: true } });
    if (!group) return { error: "選的階段不在這個專案裡" };
  }
  if (input.itemId) {
    const item = await prisma.item.findFirst({ where: { id: input.itemId, boardId: input.boardId, deletedAt: null }, select: { id: true } });
    if (!item) return { error: "選的工作項不在這個專案裡" };
  }
  const data = {
    type: input.type,
    boardId: input.boardId,
    groupId: input.groupId,
    itemId: input.itemId,
    title: input.title,
    purpose: input.purpose,
    category: EXPENSE_TYPE_CATEGORY[input.type],
    amount: input.amount,
    startDate: input.startDate,
    endDate: input.endDate,
    costDate: input.costDate,
    destination: input.destination,
    vendor: input.vendor,
  };
  if (!id) {
    const created = await prisma.expenseRequest.create({ data: { ...data, applicantId: session.userId } });
    revalidatePath("/expense");
    return { id: created.id };
  }
  const existing = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true } });
  if (!existing) return { error: "找不到這張申請單" };
  if (existing.applicantId !== session.userId) return { error: "權限不足:只有申請人可以修改" };
  if (existing.status !== "DRAFT" && existing.status !== "REJECTED") return { error: "簽核中或已核准的申請不能修改" };
  await prisma.$transaction([
    prisma.expenseApprovalStep.deleteMany({ where: { requestId: id } }),
    prisma.expenseRequest.update({ where: { id }, data: { ...data, status: "DRAFT", submittedAt: null, decidedAt: null } }),
  ]);
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  return { id };
}

/** 送審:依這一種申請的設定組出關卡(PM → PL → 直屬主管 → 總經理…),第一關的人收到通知。 */
export async function submitExpenseRequest(id: string): Promise<Result & { status?: ExpenseRequestStatus }> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, include: { board: { select: { name: true } } } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId) return { error: "權限不足:只有申請人可以送審" };
  if (req.status !== "DRAFT" && req.status !== "REJECTED") return { error: "這張申請單已經送審過了" };
  await requireBoardAccess(req.boardId, session);
  const invalid = validateExpenseInput({
    type: req.type,
    boardId: req.boardId,
    groupId: req.groupId,
    itemId: req.itemId,
    title: req.title,
    purpose: req.purpose,
    amount: req.amount,
    startDate: req.startDate,
    endDate: req.endDate,
    costDate: req.costDate,
    destination: req.destination,
    vendor: req.vendor,
  });
  if (invalid) return { error: invalid };

  const [settings, holders] = await Promise.all([
    loadTypeSettings(),
    loadStepHolders({ boardId: req.boardId, groupId: req.groupId, applicantId: session.userId }),
  ]);
  const plan = planSteps({ setting: settings[req.type], amount: req.amount, applicantId: session.userId, holders });
  if (plan.problems.length > 0) return { error: plan.problems.join("\n") };

  const status: ExpenseRequestStatus = plan.steps.length === 0 ? "APPROVED" : "PENDING";
  await prisma.$transaction([
    prisma.expenseApprovalStep.deleteMany({ where: { requestId: id } }),
    prisma.expenseApprovalStep.createMany({ data: plan.steps.map((s) => ({ requestId: id, order: s.order, kind: s.kind, approverIds: s.approverIds })) }),
    prisma.expenseRequest.update({
      where: { id },
      data: { status, submittedAt: new Date(), decidedAt: status === "APPROVED" ? new Date() : null },
    }),
  ]);
  const label = `${formatExpenseNumber(req.number)}「${req.title}」`;
  await logAudit(
    "APPROVAL",
    session.userId,
    `送出費用申請 ${label}(${EXPENSE_TYPE_LABELS[req.type]} ${req.amount} 元),${status === "APPROVED" ? "不需要簽核,直接核准" : `共 ${plan.steps.length} 關`}`,
    req.boardId
  );
  if (plan.steps[0]) {
    await notifyApproval({
      userIds: plan.steps[0].approverIds,
      actorId: session.userId,
      message: `${session.name}送出費用申請 ${label}(${req.amount} 元),等你簽核`,
      link: `/expense/${id}`,
    });
  }
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/expense/approvals");
  return { status };
}

/** 輪到我的那一關:核准或退回(退回要寫原因)。簽完換下一關的人收到通知;最後一關簽完就核准,通知申請人。 */
export async function decideExpenseRequest(id: string, decision: "APPROVED" | "REJECTED", comment = ""): Promise<Result> {
  const session = await requireExpenseActor();
  const reason = comment.trim();
  if (decision === "REJECTED" && !reason) return { error: "退回要寫原因,申請人才知道要補什麼" };
  if (reason.length > 4000) return { error: "內容太長了(上限 4000 字)" };

  const result = await prisma.$transaction(
    async (tx): Promise<Result & { req?: { number: number; title: string; applicantId: string | null; boardId: string }; next?: string[]; done?: "APPROVED" | "REJECTED" }> => {
      await tx.$queryRaw`SELECT id FROM "ExpenseRequest" WHERE id = ${id} FOR UPDATE`;
      const req = await tx.expenseRequest.findUnique({ where: { id }, include: { steps: { orderBy: { order: "asc" } } } });
      if (!req) return { error: "找不到這張申請單" };
      if (!canSignNow(req.steps, req.status, session.userId)) return { error: "現在還沒輪到你簽,或這張已經處理過了" };
      const step = currentStep(req.steps)!;
      await tx.expenseApprovalStep.update({
        where: { id: step.id },
        data: { decision, comment: reason, decidedById: session.userId, decidedAt: new Date() },
      });
      const info = { number: req.number, title: req.title, applicantId: req.applicantId, boardId: req.boardId };
      if (decision === "REJECTED") {
        await tx.expenseRequest.update({ where: { id }, data: { status: "REJECTED", decidedAt: new Date() } });
        return { req: info, done: "REJECTED" };
      }
      const next = req.steps.find((s) => s.order > step.order && s.decision === null);
      if (!next) {
        await tx.expenseRequest.update({ where: { id }, data: { status: "APPROVED", decidedAt: new Date() } });
        return { req: info, done: "APPROVED" };
      }
      return { req: info, next: next.approverIds };
    },
    { timeout: 15_000 }
  );
  if (result.error || !result.req) return { error: result.error };
  const label = `${formatExpenseNumber(result.req.number)}「${result.req.title}」`;
  await logAudit(
    "APPROVAL",
    session.userId,
    `${decision === "APPROVED" ? "核准" : "退回"}費用申請 ${label}${reason ? `:${reason}` : ""}`,
    result.req.boardId
  );
  const link = `/expense/${id}`;
  if (result.done === "REJECTED" && result.req.applicantId) {
    await notifyApproval({ userIds: [result.req.applicantId], actorId: session.userId, message: `${session.name}退回了你的費用申請 ${label}:${reason}`, link });
  } else if (result.done === "APPROVED" && result.req.applicantId) {
    await notifyApproval({ userIds: [result.req.applicantId], actorId: session.userId, message: `你的費用申請 ${label} 已核准,可以開始執行並於事後核銷`, link });
  } else if (result.next) {
    await notifyApproval({ userIds: result.next, actorId: session.userId, message: `費用申請 ${label} 輪到你簽核`, link });
  }
  revalidatePath("/expense");
  revalidatePath(link);
  revalidatePath("/expense/approvals");
  return {};
}

/** 撤回進行中的申請(申請人或管理者)。 */
export async function cancelExpenseRequest(id: string): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true, number: true, title: true, boardId: true } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以撤回" };
  if (req.status !== "PENDING") return { error: "只有簽核中的申請可以撤回" };
  await prisma.expenseRequest.update({ where: { id }, data: { status: "CANCELED", decidedAt: new Date() } });
  await logAudit("APPROVAL", session.userId, `撤回費用申請 ${formatExpenseNumber(req.number)}「${req.title}」`, req.boardId);
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/expense/approvals");
  return {};
}

/** 刪除草稿、被退回或已撤回的申請。 */
export async function deleteExpenseRequest(id: string): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以刪除" };
  if (req.status !== "DRAFT" && req.status !== "REJECTED" && req.status !== "CANCELED") return { error: "只有草稿、已退回或已撤回的申請可以刪除" };
  await prisma.expenseRequest.delete({ where: { id } });
  revalidatePath("/expense");
  return {};
}

// ───────────────────────── 簽核設定(管理者) ─────────────────────────

export type ExpenseSettingsDto = {
  types: { type: ExpenseRequestType; label: string; steps: ExpenseStepKind[]; gmThreshold: number }[];
  gmUserId: string | null;
  users: { id: string; name: string }[];
};

export async function getExpenseSettings(): Promise<ExpenseSettingsDto> {
  await requireExpenseAdmin();
  const [settings, gmUserId, users] = await Promise.all([
    loadTypeSettings(),
    loadGmUserId(),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    types: EXPENSE_TYPES.map((type) => ({ type, label: EXPENSE_TYPE_LABELS[type], ...settings[type] })),
    gmUserId,
    users,
  };
}

export async function saveExpenseSettings(input: {
  types: { type: ExpenseRequestType; steps: ExpenseStepKind[]; gmThreshold: number }[];
  gmUserId: string | null;
}): Promise<Result> {
  const session = await requireExpenseAdmin();
  const rows: { type: ExpenseRequestType; setting: ExpenseTypeSetting }[] = [];
  for (const t of input.types) {
    if (!EXPENSE_TYPES.includes(t.type)) return { error: "不認得的申請類型" };
    const steps = normalizeSteps(t.steps);
    if (!Number.isInteger(t.gmThreshold) || t.gmThreshold < 0 || t.gmThreshold > 1_000_000_000) {
      return { error: `${EXPENSE_TYPE_LABELS[t.type]}的總經理金額門檻要是 0 以上的整數` };
    }
    rows.push({ type: t.type, setting: { steps, gmThreshold: t.gmThreshold } });
  }
  if (input.gmUserId) {
    const gm = await prisma.user.findUnique({ where: { id: input.gmUserId }, select: { id: true } });
    if (!gm) return { error: "找不到指定的總經理帳號" };
  }
  await prisma.$transaction([
    ...rows.map((r) =>
      prisma.expenseTypeConfig.upsert({
        where: { type: r.type },
        create: { type: r.type, steps: r.setting.steps, gmThreshold: r.setting.gmThreshold },
        update: { steps: r.setting.steps, gmThreshold: r.setting.gmThreshold },
      })
    ),
    prisma.expenseSetting.upsert({
      where: { id: "global" },
      create: { id: "global", gmUserId: input.gmUserId },
      update: { gmUserId: input.gmUserId },
    }),
  ]);
  await logAudit(
    "SETTINGS",
    session.userId,
    `更新費用申請系統的簽核設定:${rows
      .map((r) => `${EXPENSE_TYPE_LABELS[r.type]}「${r.setting.steps.map((k) => EXPENSE_STEP_LABELS[k]).join(" → ") || "不需簽核"}」門檻 ${r.setting.gmThreshold} 元`)
      .join(";")}`
  );
  revalidatePath("/expense/settings");
  return {};
}
