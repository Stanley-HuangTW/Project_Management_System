"use server";

import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { revalidatePath } from "next/cache";
import type { CostCategory, GroupRole, Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { accessibleBoardWhere, requireBoardAccess } from "@/shared/lib/boardAccess";
import { budgetViewableBoardIds, canViewBudgetOn } from "@/lib/budgetAccessServer";
import { buildApprovalBudget, subUsage, type SubUsage } from "@/systems/expense/lib/expenseApprovalBudget";
import type { SessionPayload } from "@/shared/lib/jwt";
import { logAudit } from "@/shared/lib/activityLog";
import { notifyApproval } from "@/shared/lib/notify";
import { mailConfigured } from "@/shared/lib/mail";
import { UserError } from "@/shared/lib/userError";
import { crossCheck, describeParsed, suggestLinesFromExcel } from "@/systems/expense/lib/expenseExcel";
import { buildProjectOverview, type ProjectOverviewRow } from "@/systems/expense/lib/expenseOverview";
import { readExpenseExcel } from "@/systems/expense/lib/expenseExcelServer";
import { loadPhaseBudgetNumbers } from "@/systems/expense/lib/expenseBudgetServer";
import { loadNreSubItems } from "@/shared/lib/nreSubItemsServer";
import { loadCategoryInfo } from "@/shared/lib/expenseCategoryInfoServer";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { viaNameOf } from "@/shared/lib/delegation";
import { asPickerUser } from "@/shared/lib/suspension";
import { DEFAULT_CATEGORY_INFO, MAX_CATEGORY_DETAIL, MAX_CATEGORY_NAME } from "@/shared/lib/expenseSubjects";
import { NRE_CATEGORIES_OF_EXPENSE_TYPE, expenseTypeOfNreCategory, type NreSubItemInfo } from "@/shared/lib/nreSubItems";
import { checkPhaseBudget, phaseBudgetWarning, type PhaseBudgetCheck } from "@/systems/expense/lib/expensePhaseBudget";
import { additionHref } from "@/systems/expense/lib/expenseBudget";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import type { SignEventDto } from "@/systems/expense/lib/expenseSignLog";
import { ensureExpenseHistory, expenseSnapshotOf, loadSignHistory, recordSignEvent } from "@/systems/expense/lib/expenseSignLogServer";
import {
  EXPENSE_CATEGORY_INFO,
  EXPENSE_TYPES,
  EXPENSE_TYPE_LABELS,
  MAX_SUBJECTS_PER_TYPE,
  NRE_SUBJECT_HINT,
  NRE_TO_EXPENSE_TYPE,
  allSuspended,
  canActAsApprover,
  canSignNow,
  withoutNreMoney,
  currentStep,
  describeLines,
  needsReapproval,
  formatExpenseNumber,
  normalizeLines,
  normalizeStepDefs,
  normalizeSubjects,
  resolveRequestCategory,
  SPEND_CATEGORY_LABELS,
  subjectKeys,
  sumLines,
  validateLines,
  type ExpenseLine,
  type SubjectDef,
  stepDefLabel,
  stepDisplayLabel,
  EXPENSE_ROLES,
  ROLE_STEP_LABELS,
  planSteps,
  progressText,
  validateExpenseInput,
  validateSettlement,
  type ExpenseDraftInput,
  type SettlementInput,
  type ExpenseRequestStatus,
  type ExpenseRequestType,
  type ExpenseStepKind,
  type StepDef,
} from "@/systems/expense/lib/expense";
import {
  expenseVisibleWhere,
  describeDefs,
  loadDefaultDefs,
  loadStepNames,
  approvalRecipients,
  notifySigners,
  loadSignContext,
  pendingSettlementIdsFor,
  resolveSettlementApprovers,
  nreRequesterProblem,
  loadSpendViewConfig,
  spendScopeFor,
  loadTypeConfigs,
  loadTypeDefs,
  loadTypeSubjects,
  resolveSteps,
  pendingExpenseIdsFor,
  resolveLedgerItemId,
  requireExpenseActor,
  requireExpenseAdmin,
} from "@/systems/expense/lib/expenseServer";

type Result = { error?: string };

const NO_LEDGER_ITEM = "這個專案(階段)底下還沒有任何工作項,費用沒有地方記帳:請先在專案管理系統建一個工作項,或在申請上選一個工作項";

/** 預算紀錄說明後面接的科目細項:「:交通 1,000、住宿 2,000」;沒有明細就空字串。 */
const breakdown = (lines: ExpenseLine[]) => (lines.length > 0 ? `:${describeLines(lines)}` : "");

/** 核准時在專案管理系統的預算裡記一筆「已承諾」(核准的金額先算進去,預算頁的「還剩多少可用」才準)。 */
async function bookCommitment(
  tx: Prisma.TransactionClient,
  req: { id: string; number: number; title: string; boardId: string; groupId: string | null; itemId: string | null; category: CostCategory; amount: number; lines: Prisma.JsonValue; vendor: string | null; costDate: string; applicantId: string | null }
): Promise<boolean> {
  const itemId = await resolveLedgerItemId(req, tx);
  if (!itemId) return false;
  const commitment = await tx.commitment.create({
    data: {
      itemId,
      category: req.category,
      amount: req.amount,
      currency: "TWD",
      originalAmount: req.amount,
      fxRate: 1,
      vendor: req.vendor,
      expectedDate: req.costDate,
      note: `費用申請 ${formatExpenseNumber(req.number)}「${req.title}」(預估)${breakdown(normalizeLines(req.lines))}`,
      createdById: req.applicantId,
    },
  });
  await tx.expenseRequest.update({ where: { id: req.id }, data: { commitmentId: commitment.id } });
  return true;
}

export type ExpenseStepDto = {
  order: number;
  kind: ExpenseStepKind;
  kindLabel: string;
  /** 送出當下存的關卡名稱;舊的申請是空的。 */
  label: string;
  approverIds: string[];
  approverNames: string[];
  decision: "APPROVED" | "REJECTED" | null;
  comment: string;
  decidedByName: string | null;
  decidedAt: string | null;
  /** 代理人代簽時代理人的名字(畫面標「代理人 X 代簽」);本人簽的是 null。 */
  viaName: string | null;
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
  /** 歸到哪一列 NRE 報價(沒有就是 null)。 */
  nreLineId: string | null;
  /** 那一列報價現在的內容;amount 只給看得到這個專案預算金額的人。nreLineId 有值而這裡是 null = 那一列已經不在報價單上。 */
  nreItem: { title: string; subItem: string | null; phaseName: string | null; amount: number | null } | null;
  itemId: string | null;
  itemName: string | null;
  category: CostCategory;
  /** 費用算在專案的哪個預算階段(沒選是 null)。 */
  phaseId: string | null;
  phaseName: string | null;
  /** 預估金額(核准的就是這個數字):預估明細的加總。 */
  amount: number;
  /** 預估明細(一列一個會計科目);舊的申請沒有明細就是空的。 */
  lines: ExpenseLine[];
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
  /** 核銷:實際金額、日期、說明、核銷時間(還沒核銷是 null)。 */
  actualAmount: number | null;
  /** 核銷明細(實際發生);舊的核銷沒有明細就是空的。 */
  actualLines: ExpenseLine[];
  actualDate: string | null;
  settlementNote: string;
  settledAt: string | null;
  /** 核銷超過預估、等再次同意:等誰、(退回時的)原因、最後一位決定的人與時間。 */
  settleApproverNames: string[];
  settleComment: string;
  settleDecidedByName: string | null;
  settleDecidedAt: string | null;
  /** 超過預估的核銷由代理人代為決定時代理人的名字。 */
  settleViaName: string | null;
  /** 看的這個人現在能對「核銷超過預估」按同意 / 退回。 */
  canSignSettlement: boolean;
  /** 申請人可以撤回「核銷中」的核銷。 */
  canWithdrawSettlement: boolean;
  /** 預算裡有沒有這張申請的「已承諾」(核准後、核銷前)。 */
  committed: boolean;
  /** 核銷的憑證(附件)。 */
  attachments: { id: string; fileName: string; size: number }[];
  /** 申請人(或管理者)可以補上傳 / 刪除憑證(已核銷的)。 */
  canAttach: boolean;
  steps: ExpenseStepDto[];
  /** 「PM 已簽 → PL 簽核中 → …」。 */
  progress: string;
  /** 看的這個人現在能簽(核准 / 退回)。 */
  canSign: boolean;
  /** 輪到我、而且前面還有一關:可以退回前一關。 */
  canReturnPrevious: boolean;
  /** 簽核歷程(送出、核准、退回、重送…)。 */
  history: SignEventDto[];
  /** 申請人可以修改(草稿、被退回的)。 */
  canEdit: boolean;
  /** 申請人可以核銷(已核准、還沒核銷的)。 */
  canSettle: boolean;
  /** 申請人(或管理者)可以撤回進行中的、或已核准還沒核銷的(撤回時預算裡的已承諾一併拿掉)。 */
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
  expense: { select: { attachments: { orderBy: { createdAt: "asc" as const }, select: { id: true, fileName: true, size: true } } } },
};

async function toDtos(
  rows: Awaited<ReturnType<typeof prisma.expenseRequest.findMany<{ include: typeof requestInclude }>>>,
  viewer: { userId: string; role: string }
): Promise<ExpenseRequestDto[]> {
  const ids = [...new Set(rows.flatMap((r) => [...r.steps.flatMap((s) => s.approverIds), ...r.settleApproverIds, ...(r.settleDecidedById ? [r.settleDecidedById] : [])]))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, suspendedAt: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  // 指定中的簽核人停用了要看得出來(名字後面「(停用)」);已經簽完的紀錄照原名。
  const approverNameOf = new Map(users.map((u) => [u.id, asPickerUser(u).name]));
  const signContext = await loadSignContext(viewer.userId);
  const phaseIds = [...new Set(rows.flatMap((r) => (r.phaseId ? [r.phaseId] : [])))];
  const phases = phaseIds.length ? await prisma.budgetPhase.findMany({ where: { id: { in: phaseIds } }, select: { id: true, name: true } }) : [];
  const phaseNameOf = new Map(phases.map((p) => [p.id, p.name]));
  const categoryInfo = await loadCategoryInfo();
  const historyOf = await loadSignHistory(prisma, "requestId", rows.map((r) => r.id));
  const isAdmin = viewer.role === "ADMIN";
  const nreIds = [...new Set(rows.flatMap((r) => (r.nreLineId ? [r.nreLineId] : [])))];
  const nreLines = nreIds.length
    ? await prisma.nreLine.findMany({ where: { id: { in: nreIds } }, select: { id: true, boardId: true, description: true, amount: true, subItem: { select: { name: true } }, phase: { select: { name: true } } } })
    : [];
  const nreLineOf = new Map(nreLines.map((l) => [l.id, l]));
  const moneyBoards = await budgetViewableBoardIds([...new Set(nreLines.map((l) => l.boardId))], viewer as SessionPayload);
  const nreItemOf = (nreLineId: string | null, boardId: string): ExpenseRequestDto["nreItem"] => {
    const line = nreLineId ? nreLineOf.get(nreLineId) : undefined;
    if (!line || line.boardId !== boardId) return null;
    return { title: line.description, subItem: line.subItem?.name ?? null, phaseName: line.phase?.name ?? null, amount: moneyBoards.has(boardId) ? line.amount : null };
  };
  return rows.map((r) => {
    const steps: ExpenseStepDto[] = r.steps.map((s) => ({
      order: s.order,
      kind: s.kind,
      kindLabel: stepDisplayLabel(s),
      label: s.label,
      approverIds: s.approverIds,
      approverNames: s.approverIds.map((id) => approverNameOf.get(id) ?? "(已刪除的帳號)"),
      decision: s.decision,
      comment: s.comment,
      decidedByName: s.decidedBy?.name ?? null,
      decidedAt: s.decidedAt?.toISOString() ?? null,
      viaName: s.viaName,
    }));
    const mine = r.applicantId === viewer.userId;
    const status = r.status as ExpenseRequestStatus;
    return {
      id: r.id,
      number: r.number,
      numberLabel: formatExpenseNumber(r.number),
      type: r.type,
      typeLabel: `${categoryInfo[r.type].code} ${categoryInfo[r.type].name}`,
      status,
      title: r.title,
      purpose: r.purpose,
      boardId: r.boardId,
      boardName: r.board.name,
      groupId: r.groupId,
      nreLineId: r.nreLineId,
      nreItem: nreItemOf(r.nreLineId, r.boardId),
      groupName: r.group?.name ?? null,
      itemId: r.itemId,
      itemName: r.item?.name ?? null,
      category: r.category,
      phaseId: r.phaseId,
      phaseName: r.phaseId ? (phaseNameOf.get(r.phaseId) ?? null) : null,
      amount: r.amount,
      lines: normalizeLines(r.lines),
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
      actualAmount: r.actualAmount,
      actualLines: normalizeLines(r.actualLines),
      actualDate: r.actualDate,
      settlementNote: r.settlementNote,
      settledAt: r.settledAt?.toISOString() ?? null,
      settleApproverNames: r.settleApproverIds.map((id) => approverNameOf.get(id) ?? "(已刪除的帳號)"),
      settleComment: r.settleComment,
      settleDecidedByName: r.settleDecidedById ? (nameOf.get(r.settleDecidedById) ?? "(已刪除的帳號)") : null,
      settleDecidedAt: r.settleDecidedAt?.toISOString() ?? null,
      settleViaName: r.settleViaName,
      canSignSettlement: status === "SETTLING" && canActAsApprover(r.settleApproverIds, signContext, r.applicantId),
      canWithdrawSettlement: mine && status === "SETTLING",
      committed: !!r.commitmentId && (status === "APPROVED" || status === "SETTLING"),
      attachments: r.expense?.attachments ?? [],
      canAttach: (mine || isAdmin) && status === "SETTLED",
      steps,
      progress: progressText(steps, status),
      canSign: canSignNow(steps, status, signContext, r.applicantId),
      canReturnPrevious: canSignNow(steps, status, signContext, r.applicantId) && steps.some((s) => s.order < (currentStep(steps)?.order ?? 0)),
      history: historyOf.get(r.id) ?? [],
      canEdit: mine && (status === "DRAFT" || status === "REJECTED"),
      canSettle: mine && status === "APPROVED",
      canCancel: (mine || isAdmin) && (status === "PENDING" || status === "APPROVED"),
      canDelete: (mine || isAdmin) && (status === "DRAFT" || status === "REJECTED" || status === "CANCELED"),
    };
  });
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
  const row = await prisma.expenseRequest.findFirst({ where: { id, ...expenseVisibleWhere(session) }, include: requestInclude });
  if (!row) return null;
  return (await toDtos([row], session))[0];
}

export type ExpensePhaseBudget = {
  phaseName: string;
  /** 這個階段有沒有對應到看板上的工作項(沒有的話,花費歸不到這個階段)。 */
  linked: boolean;
  /** 各費用類別的核准預算、已承諾(未結清)、已發生。 */
  rows: Record<string, { budget: number; committed: number; spent: number }>;
  /** 看的人可不可以提追加預算(這個專案的 PMD / Project Leader 或管理者)。 */
  canAdd: boolean;
};

/**
 * 申請表單上的「預算對照」:這個專案的某個預算階段,各費用類別的核准預算、已核准・尚未發生、已發生。
 * 只有看得到這個專案預算金額的人才給(看不到就回 hidden,畫面不顯示對照)。
 */
export async function getExpensePhaseBudget(boardId: string, phaseId: string): Promise<{ hidden?: true; data?: ExpensePhaseBudget }> {
  const session = await requireExpenseActor();
  const board = await prisma.board.findFirst({ where: { id: boardId, ...accessibleBoardWhere(session) }, select: { id: true } });
  if (!board || !(await canViewBudgetOn(boardId, session))) return { hidden: true };
  const data = await loadPhaseBudgetNumbers(boardId, phaseId);
  return data ? { data: { ...data, canAdd: (await nreRequesterProblem(session, boardId)) === null } } : { hidden: true };
}

export type ExpenseBudgetCheckDto = {
  phaseName: string;
  linked: boolean;
  categoryLabel: string;
  check: PhaseBudgetCheck;
  warning: string | null;
  /** 超支、而且看的人可以提追加時:「申請追加預算」的連結(帶好階段、類別與差額)。 */
  addHref: string | null;
};

/**
 * 申請單頁的「預算對照」:這張申請在它的預算階段、費用類別上,核准預算還剩多少、有沒有超過。
 * 已經核准 / 核銷的申請,它的金額已經算在已承諾 / 已發生裡,不再重複加。看得到預算金額的人,以及這張申請的簽核人才看得到。
 */
export async function getExpenseBudgetCheck(requestId: string): Promise<ExpenseBudgetCheckDto | null> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findFirst({
    where: { id: requestId, ...expenseVisibleWhere(session) },
    select: { boardId: true, phaseId: true, category: true, amount: true, status: true, steps: { select: { approverIds: true } } },
  });
  if (!req || !req.phaseId) return null;
  const isApprover = req.steps.some((s) => s.approverIds.includes(session.userId));
  if (!isApprover && !(await canViewBudgetOn(req.boardId, session))) return null;
  const numbers = await loadPhaseBudgetNumbers(req.boardId, req.phaseId);
  if (!numbers) return null;
  const counted = req.status === "DRAFT" || req.status === "PENDING" || req.status === "REJECTED";
  const check = checkPhaseBudget(numbers.rows[req.category], counted ? req.amount : 0);
  const categoryLabel = SPEND_CATEGORY_LABELS[req.category as keyof typeof SPEND_CATEGORY_LABELS] ?? req.category;
  const addHref = check.over && (await nreRequesterProblem(session, req.boardId)) === null ? additionHref(req.boardId, { phaseId: req.phaseId, category: req.category, amount: -check.remaining }) : null;
  return { phaseName: numbers.phaseName, linked: numbers.linked, categoryLabel, check, warning: counted ? phaseBudgetWarning(check, numbers.phaseName, categoryLabel) : null, addHref };
}

export type ExpenseApprovalBudgetDto = ReturnType<typeof buildApprovalBudget> & { subs: SubUsage[]; typeLabels: Record<ExpenseRequestType, string> };

/**
 * 申請單頁給簽核人看的「專案預算與這次花費」:全專案各大項的預算與用量、這次占大項與子項的比例、超出提醒。
 * 能看的人:這張單任何一關(含核銷超支再次同意)的簽核人,或看得到這個專案預算金額的人。其他人回 null。
 */
export async function getExpenseApprovalBudget(requestId: string): Promise<ExpenseApprovalBudgetDto | null> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findFirst({
    where: { id: requestId, ...expenseVisibleWhere(session) },
    include: { steps: { select: { approverIds: true } } },
  });
  if (!req || req.status === "CANCELED") return null;
  const signContext = await loadSignContext(session.userId);
  const isApprover = [...req.steps.map((s) => s.approverIds), req.settleApproverIds].some((ids) => canActAsApprover(ids, signContext, req.applicantId));
  if (!isApprover && !(await canViewBudgetOn(req.boardId, session))) return null;

  const boardId = req.boardId;
  const [budgets, commitments, expenses, others, nreLines, categoryInfo] = await Promise.all([
    prisma.budget.findMany({ where: { category: { not: "LABOUR" }, OR: [{ phase: { boardId } }, { item: { boardId } }] }, select: { category: true, amount: true } }),
    prisma.commitment.findMany({ where: { settled: false, category: { not: "LABOUR" }, item: { boardId } }, select: { id: true, category: true, amount: true } }),
    prisma.expense.findMany({ where: { category: { not: "LABOUR" }, item: { boardId } }, select: { id: true, category: true, amount: true } }),
    prisma.expenseRequest.findMany({ where: { boardId, id: { not: req.id }, status: { in: ["APPROVED", "SETTLING", "SETTLED"] } }, select: { nreLineId: true, lines: true, status: true, actualAmount: true, amount: true } }),
    prisma.nreLine.findMany({ where: { boardId }, select: { id: true, category: true, amount: true, description: true, subItem: { select: { name: true } } } }),
    loadCategoryInfo(),
  ]);
  // 核銷中 / 已核銷的,要簽、要看的是實際金額。
  const thisAmount = (req.status === "SETTLING" || req.status === "SETTLED" ? req.actualAmount : null) ?? req.amount;
  // 這張單自己已經記在預算上的帳拿掉,不然「這次」會算兩次。
  const budget = buildApprovalBudget({
    budgets,
    commitments: commitments.filter((c) => c.id !== req.commitmentId),
    expenses: expenses.filter((e) => e.id !== req.expenseId),
    category: req.category,
    thisAmount,
  });

  // 子項:歸屬到某個 NRE 項目就對那一項;否則依明細選的子項,對 NRE 報價單上同大項、同子項的估算。
  const subs: SubUsage[] = [];
  const linked = req.nreLineId ? nreLines.find((l) => l.id === req.nreLineId) : undefined;
  if (linked) {
    const earlier = others.filter((o) => o.nreLineId === linked.id).reduce((t, o) => t + ((o.status === "SETTLED" ? o.actualAmount : null) ?? o.amount), 0);
    subs.push(subUsage(linked.description, linked.amount, earlier, thisAmount));
  } else {
    const ofSub = (lines: unknown, name: string) => normalizeLines(lines).filter((l) => l.subItem === name).reduce((t, l) => t + l.amount, 0);
    for (const name of new Set(normalizeLines(req.lines).flatMap((l) => (l.subItem ? [l.subItem] : [])))) {
      const estimate = nreLines.filter((l) => l.subItem?.name === name && NRE_TO_EXPENSE_TYPE[l.category] === req.type).reduce((t, l) => t + l.amount, 0);
      const earlier = others.reduce((t, o) => t + ofSub(o.lines, name), 0);
      subs.push(subUsage(name, estimate, earlier, ofSub(req.lines, name)));
    }
  }
  const typeLabels = Object.fromEntries(EXPENSE_TYPES.map((t) => [t, `${categoryInfo[t].code} ${categoryInfo[t].name}`])) as Record<ExpenseRequestType, string>;
  return { ...budget, subs, typeLabels };
}

export type ExpenseProjectPhaseRow = { phaseId: string; phaseName: string; linked: boolean; rows: Record<string, { budget: number; committed: number; spent: number }> };

/**
 * 專案花費展開「各階段」:這個專案每個預算階段、每個費用類別的核准預算、已核准・尚未發生、已發生。
 * 只有專案花費看得到這個專案的人(管理者、總經理,或設定頁指定的)才能看。
 */
export async function getExpenseProjectPhases(boardId: string): Promise<ExpenseProjectPhaseRow[]> {
  const session = await requireExpenseActor();
  const scope = await spendScopeFor(session);
  if (!scope.all && !scope.boardIds.includes(boardId)) throw new UserError("權限不足:你看不到這個專案的花費");
  const phases = await prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true } });
  const out: ExpenseProjectPhaseRow[] = [];
  for (const p of phases) {
    const n = await loadPhaseBudgetNumbers(boardId, p.id);
    if (n) out.push({ phaseId: p.id, phaseName: n.phaseName, linked: n.linked, rows: n.rows });
  }
  return out;
}

/** 一類申請可以選的會計科目(核銷表單用)。 */
export async function getExpenseSubjects(type: ExpenseRequestType): Promise<SubjectDef[]> {
  await requireExpenseActor();
  return (await loadTypeSubjects())[type] ?? [];
}

/** 輪到我簽的申請單。 */
export async function listMyPendingExpenseSignatures(): Promise<ExpenseRequestDto[]> {
  const session = await requireExpenseActor();
  const ids = [...(await pendingExpenseIdsFor(session.userId)), ...(await pendingSettlementIdsFor(session.userId))];
  if (ids.length === 0) return [];
  const rows = await prisma.expenseRequest.findMany({ where: { id: { in: ids } }, orderBy: { submittedAt: "asc" }, include: requestInclude });
  return toDtos(rows, session);
}

export type ExpenseFormContext = {
  /** phases 的 groupId:預算階段對應的工作項在哪個分組(挑 NRE 項目時,選了「階段」就只列那個分組的預算階段)。 */
  boards: { id: string; name: string; groups: { id: string; name: string }[]; phases: { id: string; name: string; startDate: string; endDate: string; groupId: string | null }[] }[];
  /** 每一種申請要簽哪些關(名稱與「超過多少元才簽」):表單上預告簽核流程用。 */
  flows: Record<ExpenseRequestType, { label: string; amountOver: number | null }[]>;
  /** 每一類申請可以選的會計科目(管理者在設定頁維護)。 */
  subjects: Record<ExpenseRequestType, SubjectDef[]>;
  /** 每一類可以選的子項(費用內容說明,跟專案管理系統 NRE 報價單共用同一份);選了自動帶出會計科目。 */
  subItems: Record<ExpenseRequestType, NreSubItemInfo[]>;
  /** 每一類的顯示名稱「A 樣機製作 (Proto Plan)」(管理者可以在設定頁改名稱)。 */
  typeLabels: Record<ExpenseRequestType, string>;
};

/** 新增申請時能選的專案(自己看得到的看板)與它們的階段(分組)。 */
export async function getExpenseFormContext(): Promise<ExpenseFormContext> {
  const session = await requireExpenseActor();
  const [boardRows, defs, subjects, allSubItems] = await Promise.all([
    prisma.board.findMany({
      where: accessibleBoardWhere(session),
      orderBy: { name: "asc" },
      select: { id: true, name: true, groups: { orderBy: { order: "asc" }, select: { id: true, name: true } } },
    }),
    loadTypeDefs(),
    loadTypeSubjects(),
    loadNreSubItems(),
  ]);
  const categoryInfo = await loadCategoryInfo();
  const typeLabels = Object.fromEntries(EXPENSE_TYPES.map((t) => [t, `${categoryInfo[t].code} ${categoryInfo[t].name}`])) as ExpenseFormContext["typeLabels"];
  const subItems = Object.fromEntries(EXPENSE_TYPES.map((t) => [t, allSubItems.filter((s) => NRE_CATEGORIES_OF_EXPENSE_TYPE[t].includes(s.category))])) as ExpenseFormContext["subItems"];
  // 預算階段(EVT1、EVT2…):費用算在哪個階段,階段的預算管控才算得到。
  const phaseRows = await prisma.budgetPhase.findMany({ where: { boardId: { in: boardRows.map((b) => b.id) } }, orderBy: { order: "asc" }, select: { id: true, boardId: true, name: true, startDate: true, endDate: true, itemId: true } });
  const groupOfItem = await groupIdsOfItems(phaseRows.map((p) => p.itemId));
  const boards = boardRows.map((b) => ({
    ...b,
    phases: phaseRows.filter((p) => p.boardId === b.id).map(({ id, name, startDate, endDate, itemId }) => ({ id, name, startDate, endDate, groupId: (itemId && groupOfItem.get(itemId)) || null })),
  }));
  const flowEntries = await Promise.all(EXPENSE_TYPES.map(async (type) => [type, await describeDefs(defs[type])] as const));
  return { boards, flows: Object.fromEntries(flowEntries) as ExpenseFormContext["flows"], subjects, subItems, typeLabels };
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
    lines: normalizeLines(input.lines),
    // 申請金額就是明細的加總,不信畫面送來的數字。
    amount: sumLines(normalizeLines(input.lines)),
  };
}

export type ExpenseNrePrefill = {
  nreLineId: string;
  type: ExpenseRequestType;
  boardId: string;
  groupId: string | null;
  itemId: string | null;
  phaseId: string | null;
  title: string;
  purpose: string;
  vendor: string;
  costDate: string;
  lines: ExpenseLine[];
  /** 這筆報價的來源說明,表單上方顯示:「NRE 報價單:打樣與樣品 · EVT1」。 */
  sourceLabel: string;
  /** 預算階段名稱;涵蓋整個專案的是 null。 */
  phaseName: string | null;
  /** 這個項目標的會計科目與子項(沒標就是空字串):表單依明細選的科目 / 子項列出相符的。 */
  subject: string;
  subItem: string;
};

/** 工作項 id → 它所在的分組 id(刪掉的工作項不算)。 */
async function groupIdsOfItems(itemIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = itemIds.filter((v): v is string => !!v);
  const items = ids.length ? await prisma.item.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, groupId: true } }) : [];
  return new Map(items.map((i) => [i.id, i.groupId]));
}

const nreLineSelect = { id: true, boardId: true, phaseId: true, category: true, description: true, basis: true, vendor: true, amount: true, startDate: true, note: true, subject: true, subItem: { select: { name: true, subject: true } }, phase: { select: { name: true, itemId: true } } } satisfies Prisma.NreLineSelect;

/** NRE 報價列 → 新增申請的預填內容;研發人力那種不能在費用申請裡申請的類別不列。 */
async function nrePrefills(lines: Prisma.NreLineGetPayload<{ select: typeof nreLineSelect }>[]): Promise<ExpenseNrePrefill[]> {
  const [groupOfItem, subjectsByType] = await Promise.all([groupIdsOfItems(lines.map((l) => l.phase?.itemId ?? null)), loadTypeSubjects()]);
  const today = taipeiTodayIso();
  return lines.flatMap((line) => {
    const type = NRE_TO_EXPENSE_TYPE[line.category];
    if (!type) return [];
    const allowed = subjectKeys(subjectsByType[type]);
    const hint = NRE_SUBJECT_HINT[line.category];
    const itemId = line.phase?.itemId && groupOfItem.has(line.phase.itemId) ? line.phase.itemId : null;
    // 報價單上沒選科目、但子項有綁科目的,用子項的科目。
    const subject = [line.subject, line.subItem?.subject].find((v) => !!v && allowed.includes(v)) ?? "";
    const subItem = line.subItem?.name.slice(0, 200) ?? "";
    return [
      {
        nreLineId: line.id,
        type,
        boardId: line.boardId,
        groupId: itemId ? groupOfItem.get(itemId)! : null,
        itemId,
        phaseId: line.phaseId,
        phaseName: line.phase?.name ?? null,
        subject,
        subItem,
        title: line.description.slice(0, 200),
        purpose: [line.basis, line.note].filter((v): v is string => !!v && !!v.trim()).join("\n"),
        vendor: line.vendor ?? "",
        costDate: line.startDate ?? today,
        // 預填科目:報價單上選了會計科目(而且在這一類的科目清單裡)就用它,沒有再用預設提示;子項(費用內容說明)帶進細部資訊。
        lines: [
          {
            subject: subject || (hint && allowed.includes(hint) ? hint : ""),
            amount: line.amount,
            ...(subItem ? { note: subItem, subItem } : {}),
          },
        ],
        sourceLabel: `NRE 報價單 · ${line.phase?.name ?? "整個專案"} · ${line.description}`,
      },
    ];
  });
}

/**
 * 專案管理系統 NRE 報價單每一列的「申請」連到 /expense/new?nreLineId=…:在伺服器端用 id 查那一列報價,預填新增申請表
 * (專案、階段、類型、金額、說明),申請人可以再改。不信網址上的任何數字。
 * 看不到那個專案、看不到預算金額、找不到報價,都當一般的空白申請(不透露報價存不存在);專案成員但不是 PMD / Project Leader、
 * 或是研發人力(I06,不能申請)會給一句說明。
 */
export async function getExpenseNrePrefill(nreLineId: string): Promise<{ prefill?: ExpenseNrePrefill; notice?: string }> {
  const session = await requireExpenseActor();
  const line = await prisma.nreLine.findUnique({ where: { id: nreLineId }, select: nreLineSelect });
  if (!line) return {};
  const board = await prisma.board.findFirst({ where: { id: line.boardId, ...accessibleBoardWhere(session) }, select: { id: true } });
  if (!board || !(await canViewBudgetOn(line.boardId, session))) return {};
  const problem = await nreRequesterProblem(session, line.boardId);
  if (problem) return { notice: problem };
  const [prefill] = await nrePrefills([line]);
  return prefill ? { prefill } : { notice: "研發人力工時(I06 人力費用)由專案管理的人力表預估審核,不在費用申請裡申請" };
}

/**
 * 新增申請表單上可以挑的 NRE 報價項目(挑了帶入類型、科目、子項,費用歸到那一項)。
 * 看得到這個專案的人都能挑;金額、廠商、估算基礎只給看得到預算金額的人,其他人在伺服器端就拿掉。
 */
export async function getExpenseNreOptions(boardId: string): Promise<ExpenseNrePrefill[]> {
  const session = await requireExpenseActor();
  const board = await prisma.board.findFirst({ where: { id: boardId, ...accessibleBoardWhere(session) }, select: { id: true } });
  if (!board) return [];
  const showMoney = await canViewBudgetOn(boardId, session);
  const lines = await prisma.nreLine.findMany({ where: { boardId, amount: { gt: 0 } }, orderBy: [{ phase: { order: "asc" } }, { order: "asc" }], select: nreLineSelect });
  // 階段先後(上面的查詢),同一階段照類別代碼 I01 → I05。
  const phaseRank = new Map([...new Set(lines.map((l) => l.phaseId))].map((id, i) => [id, i]));
  const options = await nrePrefills(lines);
  const sorted = options.sort((x, y) => phaseRank.get(x.phaseId)! - phaseRank.get(y.phaseId)! || EXPENSE_TYPES.indexOf(x.type) - EXPENSE_TYPES.indexOf(y.type));
  return showMoney ? sorted : sorted.map(withoutNreMoney);
}

/** 存草稿:新增(id = null)或修改自己的草稿 / 被退回的申請(被退回的改過就變回草稿,簽核重來)。 */
export async function saveExpenseDraft(id: string | null, raw: ExpenseDraftInput): Promise<Result & { id?: string }> {
  const session = await requireExpenseActor();
  const input = clean(raw);
  const invalid = validateExpenseInput(input);
  if (invalid) return { error: invalid };
  const typeSubjects = (await loadTypeSubjects())[input.type];
  const badLines = validateLines(input.lines, { allowed: subjectKeys(typeSubjects) });
  if (badLines) return { error: badLines };
  // 這張記進預算的類別:科目可以指定預算類別(例如委外認證記「驗證與認證」),同一張只能是一個類別。
  const resolved = resolveRequestCategory(input.type, input.lines.map((l) => l.subject), typeSubjects);
  if ("error" in resolved) return { error: resolved.error };
  // 預算階段:要在這個專案裡;選了就掛到階段對應的工作項(階段的預算管控才算得到這筆)。
  let ledgerItemId = input.itemId;
  const phaseId = input.phaseId || null;
  if (phaseId) {
    const phase = await prisma.budgetPhase.findFirst({ where: { id: phaseId, boardId: input.boardId }, select: { itemId: true } });
    if (!phase) return { error: "選的預算階段不在這個專案裡" };
    if (phase.itemId) ledgerItemId = phase.itemId;
  }
  // 歸到某一列 NRE 報價:那一列要真的在這個專案裡(看得到專案的人都能歸,看板權限在下面檢查)。
  // 草稿原本就歸好的不重查(那一列後來被刪掉,草稿照樣能改能存)。
  const nreLineId = raw.nreLineId || null;
  const previousNreLineId = id ? ((await prisma.expenseRequest.findUnique({ where: { id }, select: { nreLineId: true } }))?.nreLineId ?? null) : null;
  if (nreLineId && nreLineId !== previousNreLineId) {
    const nre = await prisma.nreLine.findUnique({ where: { id: nreLineId }, select: { boardId: true, category: true } });
    if (!nre || nre.boardId !== input.boardId || !NRE_TO_EXPENSE_TYPE[nre.category]) return { error: "找不到這一列 NRE 報價,或它不在你選的專案裡" };
  }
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
    itemId: ledgerItemId,
    phaseId,
    title: input.title,
    purpose: input.purpose,
    category: resolved.category,
    amount: input.amount,
    lines: input.lines as unknown as Prisma.InputJsonValue,
    startDate: input.startDate,
    endDate: input.endDate,
    costDate: input.costDate,
    destination: input.destination,
    vendor: input.vendor,
  };
  if (!id) {
    const created = await prisma.expenseRequest.create({ data: { ...data, applicantId: session.userId, nreLineId } });
    revalidatePath("/expense");
    return { id: created.id };
  }
  const existing = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true } });
  if (!existing) return { error: "找不到這張申請單" };
  if (existing.applicantId !== session.userId) return { error: "權限不足:只有申請人可以修改" };
  if (existing.status !== "DRAFT" && existing.status !== "REJECTED") return { error: "簽核中或已核准的申請不能修改" };
  await prisma.$transaction(async (tx) => {
    await ensureExpenseHistory(tx, id);
    await tx.expenseApprovalStep.deleteMany({ where: { requestId: id } });
    await tx.expenseRequest.update({ where: { id }, data: { ...data, ...(raw.nreLineId !== undefined ? { nreLineId } : {}), status: "DRAFT", submittedAt: null, decidedAt: null } });
  });
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  return { id };
}

/** 送審:依這一種申請的設定組出關卡(PM → PL → 直屬主管 → 總經理…),第一關的人收到通知。reply = 被退回後重送時給簽核人的回覆。 */
export async function submitExpenseRequest(id: string, reply = ""): Promise<Result & { status?: ExpenseRequestStatus }> {
  const session = await requireExpenseActor();
  if (reply.trim().length > 4000) return { error: "回覆太長了(上限 4000 字)" };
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
    lines: normalizeLines(req.lines),
    amount: req.amount,
    startDate: req.startDate,
    endDate: req.endDate,
    costDate: req.costDate,
    destination: req.destination,
    vendor: req.vendor,
  });
  if (invalid) return { error: invalid };
  const badLines = validateLines(normalizeLines(req.lines), { allowed: subjectKeys((await loadTypeSubjects())[req.type]) });
  if (badLines) return { error: badLines };

  const defs = (await loadTypeDefs())[req.type];
  const resolved = await resolveSteps(defs, { boardId: req.boardId, groupId: req.groupId, applicantId: session.userId });
  const plan = planSteps({ steps: resolved, amount: req.amount, applicantId: session.userId });
  const problems = [...plan.problems];
  // 核准後要在預算裡記帳,所以要有地方可以記:送出時就檢查,不要等到簽完才發現。
  if (!(await resolveLedgerItemId(req))) problems.push(NO_LEDGER_ITEM);
  if (problems.length > 0) return { error: problems.join("\n") };

  const status: ExpenseRequestStatus = plan.steps.length === 0 ? "APPROVED" : "PENDING";
  await prisma.$transaction(
    async (tx) => {
      await ensureExpenseHistory(tx, id);
      await recordSignEvent(tx, { requestId: id }, { action: "SUBMIT", actorId: session.userId, actorName: session.name, note: reply.trim(), snapshot: await expenseSnapshotOf(tx, id) });
      await tx.expenseApprovalStep.deleteMany({ where: { requestId: id } });
      await tx.expenseApprovalStep.createMany({ data: plan.steps.map((s) => ({ requestId: id, order: s.order, kind: s.kind, label: s.label, approverIds: s.approverIds })) });
      await tx.expenseRequest.update({
        where: { id },
        data: { status, submittedAt: new Date(), decidedAt: status === "APPROVED" ? new Date() : null },
      });
      if (status === "APPROVED" && !(await bookCommitment(tx, req))) throw new UserError(NO_LEDGER_ITEM);
    },
    { timeout: 15_000 }
  );
  const label = `${formatExpenseNumber(req.number)}「${req.title}」`;
  await logAudit(
    "APPROVAL",
    session.userId,
    `送出費用申請 ${label}(${EXPENSE_TYPE_LABELS[req.type]} ${req.amount} 元),${status === "APPROVED" ? "不需要簽核,直接核准" : `共 ${plan.steps.length} 關`}`,
    req.boardId
  );
  if (plan.steps[0]) {
    await notifySigners({
      userIds: await approvalRecipients(plan.steps[0].approverIds, session.userId),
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

/**
 * 輪到我的那一關:核准或退回(退回要寫原因)。退回可以退給申請人(改好重送)或前一關(那一關重看、重簽)。
 * 簽完換下一關的人收到通知;最後一關簽完就核准,通知申請人。
 */
export async function decideExpenseRequest(id: string, decision: "APPROVED" | "REJECTED", comment = "", returnTo: "APPLICANT" | "PREVIOUS" = "APPLICANT"): Promise<Result> {
  const session = await requireExpenseActor();
  const reason = comment.trim();
  if (decision === "REJECTED" && !reason) return { error: "退回要寫原因,對方才知道要補什麼" };
  if (reason.length > 4000) return { error: "內容太長了(上限 4000 字)" };
  const signContext = await loadSignContext(session.userId);
  let standIn = false;

  const result = await prisma.$transaction(
    async (tx): Promise<Result & { req?: { number: number; title: string; applicantId: string | null; boardId: string }; next?: string[]; done?: "APPROVED" | "REJECTED" | "BACK" }> => {
      await tx.$queryRaw`SELECT id FROM "ExpenseRequest" WHERE id = ${id} FOR UPDATE`;
      const req = await tx.expenseRequest.findUnique({ where: { id }, include: { steps: { orderBy: { order: "asc" } } } });
      if (!req) return { error: "找不到這張申請單" };
      if (!canSignNow(req.steps, req.status, signContext, req.applicantId)) return { error: "現在還沒輪到你簽,或這張已經處理過了" };
      const step = currentStep(req.steps)!;
      standIn = allSuspended(step.approverIds, signContext.suspended) && !step.approverIds.includes(session.userId);
      const isLast = decision === "APPROVED" && !req.steps.some((s) => s.order > step.order && s.decision === null);
      // 最後一關簽完要在預算裡記「已承諾」:沒地方記就不能核准(先檢查,免得簽了又沒記到)。
      if (isLast && !(await resolveLedgerItemId(req, tx))) return { error: NO_LEDGER_ITEM };
      const info = { number: req.number, title: req.title, applicantId: req.applicantId, boardId: req.boardId };
      const previous = req.steps.filter((s) => s.order < step.order).at(-1);
      const back = decision === "REJECTED" && returnTo === "PREVIOUS";
      if (back && !previous) return { error: "這是第一關,只能退回給申請人" };
      await ensureExpenseHistory(tx, id);
      await recordSignEvent(tx, { requestId: id }, {
        action: decision === "APPROVED" ? "APPROVE" : back ? "RETURN_PREVIOUS" : "RETURN_APPLICANT",
        stepLabel: stepDisplayLabel(step),
        actorId: session.userId,
        actorName: session.name,
        viaName: viaNameOf(session),
        note: reason,
      });
      if (back && previous) {
        // 前一關重看:清掉它的簽核(歷程裡還留著),單子維持簽核中。
        await tx.expenseApprovalStep.update({ where: { id: previous.id }, data: { decision: null, comment: "", viaName: null, decidedById: null, decidedAt: null } });
        return { req: info, next: previous.approverIds, done: "BACK" };
      }
      await tx.expenseApprovalStep.update({
        where: { id: step.id },
        data: { decision, comment: reason, decidedById: session.userId, decidedAt: new Date(), viaName: viaNameOf(session) },
      });
      if (decision === "REJECTED") {
        await tx.expenseRequest.update({ where: { id }, data: { status: "REJECTED", decidedAt: new Date() } });
        return { req: info, done: "REJECTED" };
      }
      const next = req.steps.find((s) => s.order > step.order && s.decision === null);
      if (!next) {
        await tx.expenseRequest.update({ where: { id }, data: { status: "APPROVED", decidedAt: new Date() } });
        await bookCommitment(tx, req);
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
    `${decision === "APPROVED" ? "核准" : result.done === "BACK" ? "退回前一關:" : "退回"}費用申請 ${label}${standIn ? "(原簽核人帳號停用,管理者代簽)" : ""}${reason ? `:${reason}` : ""}`,
    result.req.boardId
  );
  const link = `/expense/${id}`;
  if (result.done === "REJECTED" && result.req.applicantId) {
    await notifyApproval({ userIds: [result.req.applicantId], actorId: session.userId, message: `${session.name}退回了你的費用申請 ${label}:${reason}`, link });
  } else if (result.done === "APPROVED" && result.req.applicantId) {
    await notifyApproval({ userIds: [result.req.applicantId], actorId: session.userId, message: `你的費用申請 ${label} 已核准,可以開始執行並於事後核銷`, link });
  } else if (result.next) {
    const message = result.done === "BACK" ? `${session.name}把費用申請 ${label} 退回給你重看:${reason}` : `費用申請 ${label} 輪到你簽核`;
    await notifySigners({ userIds: await approvalRecipients(result.next, result.req.applicantId), actorId: session.userId, message, link });
  }
  revalidatePath("/expense");
  revalidatePath(link);
  revalidatePath("/expense/approvals");
  return {};
}

/** 撤回進行中的、或已核准還沒核銷的申請(申請人或管理者);已核准的撤回時,預算裡那一筆「已承諾」一併拿掉。 */
export async function cancelExpenseRequest(id: string): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true, number: true, title: true, boardId: true, commitmentId: true } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以撤回" };
  if (req.status !== "PENDING" && req.status !== "APPROVED") return { error: "只有簽核中、或已核准還沒核銷的申請可以撤回" };
  await prisma.$transaction(async (tx) => {
    await ensureExpenseHistory(tx, id);
    await recordSignEvent(tx, { requestId: id }, { action: "WITHDRAW", actorId: session.userId, actorName: session.name });
    if (req.commitmentId) await tx.commitment.deleteMany({ where: { id: req.commitmentId, settled: false } });
    await tx.expenseRequest.update({ where: { id }, data: { status: "CANCELED", decidedAt: new Date(), commitmentId: null } });
  });
  await logAudit("APPROVAL", session.userId, `撤回費用申請 ${formatExpenseNumber(req.number)}「${req.title}」`, req.boardId);
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/expense/approvals");
  return {};
}

/**
 * 把核銷記進預算:建一筆「實際支出」、結清那一筆「已承諾」、申請單變成「已核銷」。錢不會同時算兩次、也不會兩邊都沒有。
 * 申請人自己核銷(沒超過預估),或老闆再次同意之後,都走這一段。
 */
async function bookSettlement(
  tx: Prisma.TransactionClient,
  req: { id: string; number: number; title: string; boardId: string; groupId: string | null; itemId: string | null; category: CostCategory; vendor: string | null; commitmentId: string | null; applicantId: string | null },
  data: { actualAmount: number; actualLines: ExpenseLine[]; actualDate: string; note: string },
  extra: Prisma.ExpenseRequestUncheckedUpdateInput = {}
): Promise<Result> {
  const commitment = req.commitmentId ? await tx.commitment.findUnique({ where: { id: req.commitmentId } }) : null;
  const itemId = commitment?.itemId ?? (await resolveLedgerItemId(req, tx));
  if (!itemId) return { error: NO_LEDGER_ITEM };
  const expense = await tx.expense.create({
    data: {
      itemId,
      category: req.category,
      amount: data.actualAmount,
      currency: "TWD",
      originalAmount: data.actualAmount,
      fxRate: 1,
      date: data.actualDate,
      vendor: req.vendor,
      note: `費用申請 ${formatExpenseNumber(req.number)}「${req.title}」核銷(已發生)${breakdown(data.actualLines)}${data.note ? `;${data.note}` : ""}`,
      commitmentId: commitment?.id ?? null,
      createdById: req.applicantId,
    },
  });
  if (commitment && !commitment.settled) {
    await tx.commitment.update({ where: { id: commitment.id }, data: { settled: true, settledAt: new Date() } });
  }
  await tx.expenseRequest.update({
    where: { id: req.id },
    data: {
      status: "SETTLED",
      actualAmount: data.actualAmount,
      actualLines: data.actualLines as unknown as Prisma.InputJsonValue,
      actualDate: data.actualDate,
      settlementNote: data.note,
      settledAt: new Date(),
      expenseId: expense.id,
      ...extra,
    },
  });
  return {};
}

/**
 * 核銷:核准之後,申請人填實際發生的明細與日期(預先帶入預估的數字)。
 * - 實際沒有超過核准的預估:同一步把預算裡那一筆「已承諾」結清、記一筆「實際支出」,申請單變成「已核銷」。
 * - 實際比核准的高:要老闆(最後一關的簽核人)再次同意,申請單變成「核銷中」,還沒記進預算;同意後才記、退回就回到「已核准」讓申請人改。
 *   實際比核准的多,一樣要在說明寫明原因。
 */
export async function settleExpenseRequest(id: string, input: SettlementInput): Promise<Result & { pending?: boolean }> {
  const session = await requireExpenseActor();
  // 實際金額就是實際明細的加總,不信畫面送來的數字。
  const actualLines = normalizeLines(input.lines);
  const actualAmount = sumLines(actualLines);
  const note = input.note.trim();
  const badLines = validateLines(actualLines, { what: "實際" });
  if (badLines) return { error: badLines };

  const result = await prisma.$transaction(
    async (tx): Promise<Result & { req?: { number: number; title: string; boardId: string; amount: number }; waiting?: string[] }> => {
      await tx.$queryRaw`SELECT id FROM "ExpenseRequest" WHERE id = ${id} FOR UPDATE`;
      const req = await tx.expenseRequest.findUnique({ where: { id }, include: { steps: { select: { order: true, approverIds: true } } } });
      if (!req) return { error: "找不到這張申請單" };
      if (req.applicantId !== session.userId) return { error: "權限不足:只有申請人可以核銷" };
      if (req.status !== "APPROVED") return { error: "只有已核准、還沒核銷的申請可以核銷" };
      const invalid = validateSettlement(req.amount, { actualAmount, actualDate: input.actualDate, note, lines: actualLines });
      if (invalid) return { error: invalid };
      const info = { number: req.number, title: req.title, boardId: req.boardId, amount: req.amount };

      if (needsReapproval(req.amount, actualAmount)) {
        const approvers = await resolveSettlementApprovers(req);
        if (approvers.length > 0) {
          await ensureExpenseHistory(tx, id);
          await recordSignEvent(tx, { requestId: id }, { action: "SETTLE_SUBMIT", actorId: session.userId, actorName: session.name, note });
          await tx.expenseRequest.update({
            where: { id },
            data: {
              status: "SETTLING",
              actualAmount,
              actualLines: actualLines as unknown as Prisma.InputJsonValue,
              actualDate: input.actualDate,
              settlementNote: note,
              settleApproverIds: approvers,
              settleComment: "",
              settleDecidedById: null,
              settleDecidedAt: null,
              settleViaName: null,
            },
          });
          return { req: info, waiting: approvers };
        }
      }
      const booked = await bookSettlement(tx, req, { actualAmount, actualLines, actualDate: input.actualDate, note }, { settleApproverIds: [], settleComment: "" });
      return booked.error ? booked : { req: info };
    },
    { timeout: 15_000 }
  );
  if (result.error || !result.req) return { error: result.error };
  const label = `${formatExpenseNumber(result.req.number)}「${result.req.title}」`;
  if (result.waiting) {
    await logAudit("COST", session.userId, `送出費用申請 ${label} 的核銷:核准 ${result.req.amount} → 實際 ${actualAmount} 元,超過預估,等再次同意`, result.req.boardId);
    await notifySigners({
      userIds: await approvalRecipients(result.waiting, session.userId),
      actorId: session.userId,
      message: `${session.name}的費用申請 ${label} 核銷實際 ${actualAmount.toLocaleString("zh-TW")} 元,超過核准的 ${result.req.amount.toLocaleString("zh-TW")} 元,等你再次同意`,
      link: `/expense/${id}`,
    });
    revalidatePath("/expense");
    revalidatePath(`/expense/${id}`);
    revalidatePath("/expense/approvals");
    return { pending: true };
  }
  await logAudit("COST", session.userId, `核銷費用申請 ${label}:核准 ${result.req.amount} → 實際 ${actualAmount} 元`, result.req.boardId);
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/dashboard");
  return {};
}

/** 申請人撤回「核銷中」的核銷(還沒人同意前):回到「已核准」,可以重新核銷。 */
export async function withdrawExpenseSettlement(id: string): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true, number: true, title: true, boardId: true } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId) return { error: "權限不足:只有申請人可以撤回核銷" };
  if (req.status !== "SETTLING") return { error: "這張申請現在不是核銷中" };
  await prisma.$transaction(async (tx) => {
    await ensureExpenseHistory(tx, id);
    await recordSignEvent(tx, { requestId: id }, { action: "SETTLE_WITHDRAW", actorId: session.userId, actorName: session.name });
    await tx.expenseRequest.update({ where: { id }, data: { status: "APPROVED", settleApproverIds: [], settleComment: "" } });
  });
  await logAudit("COST", session.userId, `撤回費用申請 ${formatExpenseNumber(req.number)}「${req.title}」的核銷`, req.boardId);
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/expense/approvals");
  return {};
}

/**
 * 老闆再次同意核銷超過預估的部分:核准 = 記進預算的「實際支出」(申請單變成「已核銷」);
 * 退回(要寫原因)= 回到「已核准」,申請人看得到原因,可以修改實際明細或補說明後重新核銷。
 */
export async function decideExpenseSettlement(id: string, decision: "APPROVED" | "REJECTED", comment = ""): Promise<Result> {
  const session = await requireExpenseActor();
  const reason = comment.trim();
  if (decision === "REJECTED" && !reason) return { error: "退回要寫原因,申請人才知道要補什麼" };
  if (reason.length > 4000) return { error: "內容太長了(上限 4000 字)" };
  const signContext = await loadSignContext(session.userId);
  let standIn = false;

  const result = await prisma.$transaction(
    async (tx): Promise<Result & { req?: { number: number; title: string; boardId: string; applicantId: string | null; actualAmount: number } }> => {
      await tx.$queryRaw`SELECT id FROM "ExpenseRequest" WHERE id = ${id} FOR UPDATE`;
      const req = await tx.expenseRequest.findUnique({ where: { id } });
      if (!req) return { error: "找不到這張申請單" };
      if (req.status !== "SETTLING" || !canActAsApprover(req.settleApproverIds, signContext, req.applicantId)) return { error: "現在還沒輪到你簽,或這張已經處理過了" };
      standIn = !req.settleApproverIds.includes(session.userId);
      const actualAmount = req.actualAmount ?? 0;
      const info = { number: req.number, title: req.title, boardId: req.boardId, applicantId: req.applicantId, actualAmount };
      const decided = { settleComment: reason, settleDecidedById: session.userId, settleDecidedAt: new Date(), settleViaName: viaNameOf(session) };
      await ensureExpenseHistory(tx, id);
      const record = (action: "SETTLE_APPROVE" | "SETTLE_RETURN") => recordSignEvent(tx, { requestId: id }, { action, actorId: session.userId, actorName: session.name, viaName: viaNameOf(session), note: reason });
      if (decision === "REJECTED") {
        await record("SETTLE_RETURN");
        await tx.expenseRequest.update({ where: { id }, data: { status: "APPROVED", settleApproverIds: [], ...decided } });
        return { req: info };
      }
      const booked = await bookSettlement(
        tx,
        req,
        { actualAmount, actualLines: normalizeLines(req.actualLines), actualDate: req.actualDate ?? taipeiTodayIso(), note: req.settlementNote },
        decided
      );
      // 記帳失敗(沒有工作項)就什麼都沒改,歷程也不能記成已同意。
      if (booked.error) return booked;
      await record("SETTLE_APPROVE");
      return { req: info };
    },
    { timeout: 15_000 }
  );
  if (result.error || !result.req) return { error: result.error };
  const label = `${formatExpenseNumber(result.req.number)}「${result.req.title}」`;
  await logAudit(
    "APPROVAL",
    session.userId,
    `${decision === "APPROVED" ? "再次同意" : "退回"}費用申請 ${label} 的核銷(實際 ${result.req.actualAmount} 元,超過預估)${standIn ? "(原簽核人帳號停用,管理者代簽)" : ""}${reason ? `:${reason}` : ""}`,
    result.req.boardId
  );
  await notifyApproval({
    userIds: result.req.applicantId ? [result.req.applicantId] : [],
    actorId: session.userId,
    message:
      decision === "APPROVED"
        ? `${session.name}同意了你的費用申請 ${label} 的核銷(實際 ${result.req.actualAmount.toLocaleString("zh-TW")} 元),已記進專案預算`
        : `${session.name}退回了你的費用申請 ${label} 的核銷:${reason}`,
    link: `/expense/${id}`,
  });
  revalidatePath("/expense");
  revalidatePath(`/expense/${id}`);
  revalidatePath("/expense/approvals");
  revalidatePath("/dashboard");
  return {};
}

/** 20MB,跟工作項附件、預算憑證同一個上限。 */
const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;

/**
 * 核銷憑證(發票、收據、行程單…):掛在核銷時記的那筆「實際支出」上,所以專案管理系統預算頁的那一筆也看得到。
 * 檔案跟預算憑證存在同一個地方(備份腳本本來就涵蓋)。申請人或管理者,已核銷的申請才能傳。
 */
export async function uploadExpenseAttachment(requestId: string, formData: FormData): Promise<Result> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({
    where: { id: requestId },
    select: { applicantId: true, status: true, expenseId: true, number: true, title: true, boardId: true, expense: { select: { itemId: true } } },
  });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以上傳憑證" };
  if (req.status !== "SETTLED" || !req.expenseId || !req.expense) return { error: "核銷之後才能上傳憑證" };
  const file = formData.get("file");
  if (!(file instanceof File) || !file.name) return { error: "請選擇檔案" };
  if (file.size > MAX_RECEIPT_SIZE) return { error: `「${file.name}」太大了,請使用小於 20MB 的檔案` };

  const itemId = req.expense.itemId;
  const safeName = file.name.replace(/[/\\]/g, "_");
  const storedName = `${Date.now()}-${safeName}`;
  const dir = path.join(process.cwd(), "public", "uploads", itemId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, storedName), Buffer.from(await file.arrayBuffer()));
  await prisma.attachment.create({
    data: { itemId, expenseId: req.expenseId, fileName: file.name, url: `/uploads/${itemId}/${storedName}`, size: file.size, uploaderId: session.userId },
  });
  await logAudit("COST", session.userId, `費用申請 ${formatExpenseNumber(req.number)}「${req.title}」上傳核銷憑證「${file.name}」`, req.boardId);
  revalidatePath(`/expense/${requestId}`);
  return {};
}

export async function deleteExpenseAttachment(attachmentId: string): Promise<Result> {
  await blockDeleteWhenDelegating();
  const session = await requireExpenseActor();
  const attachment = await prisma.attachment.findUnique({ where: { id: attachmentId } });
  if (!attachment?.expenseId) return { error: "找不到這個檔案" };
  const req = await prisma.expenseRequest.findFirst({ where: { expenseId: attachment.expenseId }, select: { id: true, applicantId: true, number: true, title: true, boardId: true } });
  if (!req) return { error: "這個檔案不是費用申請的憑證" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以刪除憑證" };
  await prisma.attachment.delete({ where: { id: attachmentId } });
  // 紀錄已經刪掉了;檔案留在硬碟上比紀錄指向不存在的檔案好收拾。
  await unlink(path.join(process.cwd(), "public", attachment.url)).catch(() => {});
  await logAudit("COST", session.userId, `費用申請 ${formatExpenseNumber(req.number)}「${req.title}」刪除核銷憑證「${attachment.fileName}」`, req.boardId);
  revalidatePath(`/expense/${req.id}`);
  return {};
}

export type ExpenseExcelImport = {
  applicant: string | null;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  totalTwd: number;
  lines: { date: string; item: string; description: string; amountTwd: number | null }[];
  /** 讀的時候的疑點,加上跟這張申請對不上的地方。 */
  warnings: string[];
  /** 建議填進核銷的實際發生日期、說明。 */
  suggestedDate: string | null;
  suggestedNote: string;
  /** 建議的實際明細(報支單的項目對到會計科目;對不上的歸「其他」)。 */
  suggestedLines: ExpenseLine[];
};

/**
 * 讀 ERP 報支單的 Excel,回傳讀到的實際費用給核銷表單預先填好(這裡不寫任何資料,申請人看過、改過再按「核銷」)。
 * 只有申請人本人、已核准還沒核銷的申請能用。讀不出金額就回錯誤,請申請人手動填。
 */
export async function parseExpenseExcel(requestId: string, formData: FormData): Promise<Result & { result?: ExpenseExcelImport }> {
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({
    where: { id: requestId },
    select: { applicantId: true, status: true, type: true, startDate: true, endDate: true, destination: true },
  });
  const subjects = req ? subjectKeys((await loadTypeSubjects())[req.type]) : [];
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId) return { error: "權限不足:只有申請人可以匯入" };
  if (req.status !== "APPROVED") return { error: "只有已核准、還沒核銷的申請可以匯入" };
  const file = formData.get("file");
  if (!(file instanceof File) || !file.name) return { error: "請選擇檔案" };
  if (!/\.xlsx$/i.test(file.name)) return { error: "請選擇 Excel 檔(.xlsx)" };
  const parsed = await readExpenseExcel(new Uint8Array(await file.arrayBuffer()));
  if ("error" in parsed) return { error: parsed.error };
  return {
    result: {
      applicant: parsed.applicant,
      destination: parsed.destination,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      totalTwd: parsed.totalTwd,
      lines: parsed.lines,
      warnings: [...parsed.warnings, ...crossCheck(parsed, req)],
      suggestedDate: parsed.endDate ?? parsed.appliedDate,
      suggestedNote: describeParsed(parsed),
      suggestedLines: suggestLinesFromExcel(parsed, subjects),
    },
  };
}

/** 刪除草稿、被退回或已撤回的申請。 */
export async function deleteExpenseRequest(id: string): Promise<Result> {
  await blockDeleteWhenDelegating();
  const session = await requireExpenseActor();
  const req = await prisma.expenseRequest.findUnique({ where: { id }, select: { applicantId: true, status: true } });
  if (!req) return { error: "找不到這張申請單" };
  if (req.applicantId !== session.userId && session.role !== "ADMIN") return { error: "權限不足:只有申請人或管理者可以刪除" };
  if (req.status !== "DRAFT" && req.status !== "REJECTED" && req.status !== "CANCELED") return { error: "只有草稿、已退回或已撤回的申請可以刪除" };
  await prisma.expenseRequest.delete({ where: { id } });
  revalidatePath("/expense");
  return {};
}

/**
 * 各專案目前花多少錢、還有多少預算(管理者)。數字跟專案管理系統預算頁同一份帳:
 * 核准預算、已承諾(未結清的訂單 / 核准後還沒核銷的申請)、實際支出;只算費用類別,不含人力。
 */
export async function getExpenseProjectOverview(): Promise<ProjectOverviewRow[]> {
  const session = await requireExpenseActor();
  const scope = await spendScopeFor(session);
  if (!scope.all && scope.boardIds.length === 0) throw new UserError("權限不足:你沒有可以看專案花費的專案");
  const [boards, budgets, commitments, expenses, requests] = await Promise.all([
    prisma.board.findMany({ where: { deletedAt: null, ...(scope.all ? {} : { id: { in: scope.boardIds } }) }, select: { id: true, name: true } }),
    prisma.budget.findMany({
      where: { category: { not: "LABOUR" }, OR: [{ phaseId: { not: null } }, { itemId: { not: null } }] },
      select: { amount: true, category: true, phase: { select: { boardId: true } }, item: { select: { boardId: true } } },
    }),
    prisma.commitment.findMany({ where: { settled: false, category: { not: "LABOUR" } }, select: { amount: true, category: true, item: { select: { boardId: true } } } }),
    prisma.expense.findMany({ where: { category: { not: "LABOUR" } }, select: { amount: true, category: true, item: { select: { boardId: true } } } }),
    prisma.expenseRequest.findMany({ where: { status: "PENDING" }, select: { boardId: true, status: true, amount: true } }),
  ]);
  return buildProjectOverview({
    boards,
    budgets: budgets.flatMap((b) => {
      const boardId = b.phase?.boardId ?? b.item?.boardId;
      return boardId ? [{ boardId, category: b.category, amount: b.amount }] : [];
    }),
    commitments: commitments.map((c) => ({ boardId: c.item.boardId, category: c.category, amount: c.amount })),
    expenses: expenses.map((e) => ({ boardId: e.item.boardId, category: e.category, amount: e.amount })),
    requests,
  });
}

// ───────────────────────── 簽核設定(管理者) ─────────────────────────

export type ExpenseSettingsDto = {
  /** 預設簽核流程(依序):各類別勾「沿用預設」就用它。 */
  defaultSteps: StepDef[];
  /** A–E 各類別:名稱、說明、會計科目、是否沿用預設流程、自己的流程。 */
  types: { type: ExpenseRequestType; code: string; label: string; detail: string; defaultLabel: string; defaultDetail: string; followDefault: boolean; steps: StepDef[]; subjects: SubjectDef[] }[];
  /** 子項(費用內容說明,跟專案管理系統 NRE 報價單共用同一份):掛在哪個會計科目底下(subject,空白 = 不指定)、屬於哪個 NRE 大項(type)。 */
  subItems: { id: string; type: ExpenseRequestType; name: string; subject: string }[];
  /** 專案花費總覽誰看得到:這些專案角色的人看自己專案的;這些組織單位的主管與指定的人看全部。 */
  spendView: { roles: GroupRole[]; orgIds: string[]; userIds: string[] };
  /** 有新的「待我簽核」項目時寄 Email 給簽核人。 */
  signEmail: boolean;
  /** 專案管理系統的寄信設定現況(唯讀):任何一項是 false 就不會寄出信。 */
  mail: { enabled: boolean; approvalType: boolean; smtp: boolean };
  /** I06 人力費用:只列出,不能在這裡申請(由專案管理的人力表預估審核)。 */
  manpower: { code: string; label: string; detail: string };
  /** 設定時可以選的:組織單位(含主管名字)、人員、專案角色。 */
  orgUnits: { id: string; name: string; headName: string | null }[];
  /** 停用的人名字後面標「(停用)」、suspended = true(不能新選,已經選著的照樣顯示)。 */
  users: { id: string; name: string; suspended: boolean }[];
  roles: { role: GroupRole; label: string }[];
};

export async function getExpenseSettings(): Promise<ExpenseSettingsDto> {
  await requireExpenseAdmin();
  const [defaultSteps, configs, subjects, users, orgs] = await Promise.all([
    loadDefaultDefs(),
    loadTypeConfigs(),
    loadTypeSubjects(),
    prisma.user.findMany({ select: { id: true, name: true, suspendedAt: true }, orderBy: { name: "asc" } }),
    prisma.orgNode.findMany({ select: { id: true, name: true, head: { select: { name: true, suspendedAt: true } } }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
  ]);
  const [setting, system] = await Promise.all([
    prisma.expenseSetting.findUnique({ where: { id: "global" }, select: { signEmail: true } }),
    prisma.systemSettings.findUnique({ where: { id: "global" }, select: { emailNotificationsEnabled: true, enabledNotificationTypes: true } }),
  ]);
  const info = EXPENSE_CATEGORY_INFO;
  const categoryInfo = await loadCategoryInfo();
  const subItems = (await loadNreSubItems()).flatMap((i) => {
    const type = expenseTypeOfNreCategory(i.category);
    return type ? [{ id: i.id, type, name: i.name, subject: i.subject }] : [];
  });
  return {
    subItems,
    spendView: await loadSpendViewConfig(),
    signEmail: setting?.signEmail ?? true,
    mail: { enabled: system?.emailNotificationsEnabled ?? false, approvalType: system?.enabledNotificationTypes.includes("APPROVAL") ?? true, smtp: mailConfigured() },
    defaultSteps,
    types: EXPENSE_TYPES.map((type) => ({
      type,
      code: categoryInfo[type].code,
      label: categoryInfo[type].name,
      detail: categoryInfo[type].detail,
      defaultLabel: DEFAULT_CATEGORY_INFO[type].name,
      defaultDetail: DEFAULT_CATEGORY_INFO[type].detail,
      followDefault: configs[type].followDefault,
      steps: configs[type].ownSteps,
      subjects: subjects[type],
    })),
    manpower: { code: info.MANPOWER.code, label: info.MANPOWER.name, detail: info.MANPOWER.detail },
    orgUnits: orgs.map((o) => ({ id: o.id, name: o.name, headName: o.head ? asPickerUser(o.head).name : null })),
    users: users.map(asPickerUser),
    roles: EXPENSE_ROLES.map((role) => ({ role, label: ROLE_STEP_LABELS[role] })),
  };
}

const MAX_STEPS_PER_TYPE = 10;

export async function saveExpenseSettings(input: {
  spendView: { roles: GroupRole[]; orgIds: string[]; userIds: string[] };
  /** 不帶就維持原本的設定。 */
  signEmail?: boolean;
  defaultSteps: StepDef[];
  types: { type: ExpenseRequestType; label?: string; detail?: string; followDefault: boolean; steps: StepDef[]; subjects: SubjectDef[] }[];
}): Promise<Result> {
  const session = await requireExpenseAdmin();
  const spendRoles = [...new Set((input.spendView?.roles ?? []).filter((r) => EXPENSE_ROLES.includes(r)))];
  const spendOrgIds = [...new Set((input.spendView?.orgIds ?? []).filter((v) => typeof v === "string" && v))];
  const spendUserIds = [...new Set((input.spendView?.userIds ?? []).filter((v) => typeof v === "string" && v))];
  const [spendOrgs, spendUsers] = await Promise.all([
    spendOrgIds.length ? prisma.orgNode.count({ where: { id: { in: spendOrgIds } } }) : 0,
    spendUserIds.length ? prisma.user.count({ where: { id: { in: spendUserIds } } }) : 0,
  ]);
  if (spendOrgs !== spendOrgIds.length) return { error: "專案花費可見範圍裡選的組織單位已經不存在,請重新選擇" };
  if (spendUsers !== spendUserIds.length) return { error: "專案花費可見範圍裡選的人員已經不存在,請重新選擇" };
  const checkSteps = (name: string, raw: unknown): { steps: StepDef[]; error?: string } => {
    const list = Array.isArray(raw) ? raw : [];
    const steps = normalizeStepDefs(list);
    if (steps.length !== list.length) return { steps, error: `${name}有幾關的設定看不懂(組織單位或人員還沒選?),請重新選擇` };
    if (steps.length > MAX_STEPS_PER_TYPE) return { steps, error: `${name}最多 ${MAX_STEPS_PER_TYPE} 關` };
    return { steps };
  };
  const def = checkSteps("預設簽核流程", input.defaultSteps);
  if (def.error) return { error: def.error };

  const rows: { type: ExpenseRequestType; label: string | null; detail: string | null; followDefault: boolean; steps: StepDef[]; subjects: SubjectDef[] }[] = [];
  for (const t of input.types) {
    if (!EXPENSE_TYPES.includes(t.type)) return { error: "不認得的申請類型" };
    const name = EXPENSE_TYPE_LABELS[t.type];
    const followDefault = t.followDefault !== false;
    // 沿用預設的類別不存自己的流程(以前存的留著備用,取消沿用時可以接著用)。
    const own = followDefault ? { steps: [] as StepDef[] } : checkSteps(name, t.steps);
    if (own.error) return { error: own.error };
    const subjects = normalizeSubjects(t.subjects);
    if (subjects.length === 0) return { error: `${name}至少要有一個會計科目,不然申請人沒有科目可以選` };
    if (subjects.length > MAX_SUBJECTS_PER_TYPE) return { error: `${name}的會計科目最多 ${MAX_SUBJECTS_PER_TYPE} 個` };
    // NRE 大項的名稱與說明:空白或跟內建的一樣就存成 null(用內建的);代碼 A–E 固定不能改。
    const label = (t.label ?? "").trim();
    const detail = (t.detail ?? "").trim();
    if (label.length > MAX_CATEGORY_NAME) return { error: `${name}的名稱太長了(上限 ${MAX_CATEGORY_NAME} 字)` };
    if (detail.length > MAX_CATEGORY_DETAIL) return { error: `${name}的說明太長了(上限 ${MAX_CATEGORY_DETAIL} 字)` };
    rows.push({
      type: t.type,
      label: label && label !== DEFAULT_CATEGORY_INFO[t.type].name ? label : null,
      detail: detail && detail !== DEFAULT_CATEGORY_INFO[t.type].detail ? detail : null,
      followDefault,
      steps: own.steps,
      subjects,
    });
  }
  // 引用到的組織單位、人員要真的存在;指定人員一定要選人。
  const allDefs = [...def.steps, ...rows.flatMap((r) => r.steps)];
  const orgIds = [...new Set(allDefs.flatMap((d) => (d.kind === "ORG_UNIT" ? [d.orgNodeId] : [])))];
  const userIds = [...new Set(allDefs.flatMap((d) => (d.kind === "USER" ? [d.userId] : [])))];
  if (userIds.includes("")) return { error: "有「指定人員」的關卡還沒有選人" };
  const [orgs, users] = await Promise.all([
    orgIds.length ? prisma.orgNode.findMany({ where: { id: { in: orgIds } }, select: { id: true } }) : [],
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true } }) : [],
  ]);
  if (orgs.length !== orgIds.length) return { error: "有關卡選的組織單位已經不存在,請重新選擇" };
  if (users.length !== userIds.length) return { error: "有關卡指定的人員已經不存在,請重新選擇" };

  const json = (steps: StepDef[]) => steps as unknown as Prisma.InputJsonValue;
  const signEmail = typeof input.signEmail === "boolean" ? { signEmail: input.signEmail } : {};
  await prisma.$transaction([
    prisma.expenseSetting.upsert({
      where: { id: "global" },
      create: { id: "global", defaultStepDefs: json(def.steps), spendViewRoles: spendRoles, spendViewOrgIds: spendOrgIds, spendViewUserIds: spendUserIds, ...signEmail },
      update: { defaultStepDefs: json(def.steps), spendViewRoles: spendRoles, spendViewOrgIds: spendOrgIds, spendViewUserIds: spendUserIds, ...signEmail },
    }),
    ...rows.map((r) =>
      prisma.expenseTypeConfig.upsert({
        where: { type: r.type },
        create: { type: r.type, steps: [], label: r.label, detail: r.detail, followDefault: r.followDefault, subjects: r.subjects as unknown as Prisma.InputJsonValue, ...(r.followDefault ? {} : { stepDefs: json(r.steps) }) },
        update: { steps: [], label: r.label, detail: r.detail, followDefault: r.followDefault, subjects: r.subjects as unknown as Prisma.InputJsonValue, ...(r.followDefault ? {} : { stepDefs: json(r.steps) }) },
      })
    ),
  ]);
  const names = await loadStepNames(allDefs);
  const describe = (d: StepDef) =>
    `${stepDefLabel(d, { orgName: d.kind === "ORG_UNIT" ? names.orgName.get(d.orgNodeId) : null, userName: d.kind === "USER" ? names.userName.get(d.userId) : null })}${d.amountOver !== null && d.amountOver !== undefined ? `(超過 ${d.amountOver} 元)` : ""}`;
  const flow = (steps: StepDef[]) => steps.map(describe).join(" → ") || "不需簽核";
  await logAudit(
    "SETTINGS",
    session.userId,
    `更新費用申請系統的簽核設定:${typeof input.signEmail === "boolean" ? `待我簽核寄信${input.signEmail ? "開" : "關"};` : ""}專案花費可見範圍(角色 ${spendRoles.join("、") || "無"};單位 ${spendOrgIds.length} 個;指定 ${spendUserIds.length} 人);預設流程「${flow(def.steps)}」;${rows.map((r) => `${EXPENSE_TYPE_LABELS[r.type]}${r.followDefault ? "沿用預設" : `自己的流程「${flow(r.steps)}」`},會計科目:${subjectKeys(r.subjects).join("、")}`).join(";")}`
  );
  revalidatePath("/expense/settings");
  return {};
}
