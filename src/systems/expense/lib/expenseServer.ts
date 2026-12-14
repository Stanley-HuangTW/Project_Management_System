import { redirect } from "next/navigation";
import { prisma } from "@/shared/lib/prisma";
import { getSession, requireSession } from "@/shared/lib/session";
import type { SessionPayload } from "@/shared/lib/jwt";
import { UserError } from "@/shared/lib/userError";
import { managerChain } from "@/shared/lib/approvalLevels";
import { canViewBudgetOn } from "@/lib/budgetAccessServer";
import { DEFAULT_SPEND_VIEW, spendScope, type SpendScope, type SpendViewConfig } from "@/systems/expense/lib/expenseSpend";
import {
  defaultSubjectDefs,
  EXPENSE_TYPES,
  MAX_SUPERVISOR_LEVEL,
  currentStep,
  defaultStepDefs,
  legacyStepDefs,
  normalizeStepDefs,
  normalizeSubjects,
  pickSettlementApprovers,
  stepDefLabel,
  type ExpenseRequestType,
  type ResolvedStep,
  type SubjectDef,
  type StepDef,
} from "@/systems/expense/lib/expense";

/**
 * 費用申請系統的存取與資料載入(伺服器端)。不在 "use server" 檔案裡:那裡的匯出都會變成對外的 Server Action。
 *
 * 誰能進:能進專案管理系統的人(pmAccess)與管理者。管理者(ADMIN)同時是費用申請系統的管理者:
 * 看所有申請、設定簽核關卡與總經理。
 */
export async function canUseExpense(session: SessionPayload): Promise<boolean> {
  if (session.role === "ADMIN") return true;
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { pmAccess: true } });
  return !!user?.pmAccess;
}

/** 頁面用:沒登入去登入頁;不能用就送去 /no-access。 */
export async function requireExpenseSession(): Promise<SessionPayload> {
  const session = await requireSession();
  if (!(await canUseExpense(session))) redirect("/no-access");
  return session;
}

/** Server Action 用:沒有權限丟 UserError。 */
export async function requireExpenseActor(): Promise<SessionPayload> {
  const session = await requireSession();
  if (!(await canUseExpense(session))) throw new UserError("權限不足:你沒有費用申請系統的使用權限");
  return session;
}

export async function requireExpenseAdmin(): Promise<SessionPayload> {
  const session = await requireExpenseActor();
  if (session.role !== "ADMIN") throw new UserError("權限不足:只有管理者可以執行此操作");
  return session;
}

/** Route handler 用:不丟例外、不轉址。 */
export async function getExpenseActor(): Promise<SessionPayload | null> {
  const session = await getSession();
  if (!session || !(await canUseExpense(session))) return null;
  return session;
}

/**
 * 專案的 PMD / Project Leader(或管理者)才能從專案管理系統的 NRE 報價單提出費用申請、專案預算申請單;
 * 而且要看得到這個專案的預算金額。回傳 null = 可以,否則是不能的原因。
 */
export async function nreRequesterProblem(session: { userId: string; role: string }, boardId: string): Promise<string | null> {
  if (!(await canViewBudgetOn(boardId, session as SessionPayload))) return "你看不到這個專案的預算金額,不能從 NRE 報價單提出申請";
  if (session.role === "ADMIN") return null;
  const held = await prisma.groupRoleAssignment.count({ where: { userId: session.userId, role: { in: ["PMD", "TEAM_LEADER"] }, group: { boardId } } });
  return held > 0 ? null : "只有這個專案的 PMD 或 Project Leader 可以從 NRE 報價單提出申請";
}

export async function loadGmUserId(): Promise<string | null> {
  return (await prisma.expenseSetting.findUnique({ where: { id: "global" } }))?.gmUserId ?? null;
}

/**
 * 預設簽核流程:管理者在設定頁存過的用存的;沒存過就用內建的(PMD → Project Leader → 研發處主管 → 總經理),
 * 總經理用系統設定裡指定的人、研發處用名稱叫「研發處」的組織單位(找不到就留空,送審時會提醒指定)。
 */
export async function loadDefaultDefs(): Promise<StepDef[]> {
  const setting = await prisma.expenseSetting.findUnique({ where: { id: "global" }, select: { gmUserId: true, defaultStepDefs: true } });
  if (setting?.defaultStepDefs !== null && setting?.defaultStepDefs !== undefined) return normalizeStepDefs(setting.defaultStepDefs);
  const rd = await prisma.orgNode.findFirst({ where: { name: "研發處" }, select: { id: true } });
  return defaultStepDefs(setting?.gmUserId ?? null, rd?.id ?? null);
}

/**
 * 每一類申請的簽核設定:followDefault = 沿用預設流程;ownSteps = 這一類自己的流程(沒沿用時才生效,沿用時留著備用)。
 * 自己的流程優先讀新的設定(stepDefs);只有舊版固定關卡的換成新格式(舊的「總經理」換成指定人員,用原本的總經理與門檻);
 * 什麼都沒有就是預設流程的複本。
 */
export async function loadTypeConfigs(): Promise<Record<ExpenseRequestType, { followDefault: boolean; ownSteps: StepDef[] }>> {
  const [rows, gmUserId, defaults] = await Promise.all([prisma.expenseTypeConfig.findMany(), loadGmUserId(), loadDefaultDefs()]);
  const out = {} as Record<ExpenseRequestType, { followDefault: boolean; ownSteps: StepDef[] }>;
  for (const type of EXPENSE_TYPES) {
    const row = rows.find((r) => r.type === type);
    let ownSteps: StepDef[];
    if (row?.stepDefs !== null && row?.stepDefs !== undefined) ownSteps = normalizeStepDefs(row.stepDefs);
    else if (row && row.steps.length > 0) ownSteps = legacyStepDefs(row.steps, row.gmThreshold, gmUserId);
    else ownSteps = defaults.map((d) => ({ ...d }));
    out[type] = { followDefault: row?.followDefault ?? true, ownSteps };
  }
  return out;
}

/** 每一種申請實際要簽的關卡:沿用預設的用預設流程,不沿用的用自己的。 */
export async function loadTypeDefs(): Promise<Record<ExpenseRequestType, StepDef[]>> {
  const [configs, defaults] = await Promise.all([loadTypeConfigs(), loadDefaultDefs()]);
  const out = {} as Record<ExpenseRequestType, StepDef[]>;
  for (const type of EXPENSE_TYPES) out[type] = configs[type].followDefault ? defaults : configs[type].ownSteps;
  return out;
}

/** 每一類申請可以選的會計科目:設定頁存過的用設定的(空的也算設定),沒存過的用預設清單。 */
export async function loadTypeSubjects(): Promise<Record<ExpenseRequestType, SubjectDef[]>> {
  const rows = await prisma.expenseTypeConfig.findMany({ select: { type: true, subjects: true } });
  const out = {} as Record<ExpenseRequestType, SubjectDef[]>;
  for (const type of EXPENSE_TYPES) {
    const row = rows.find((r) => r.type === type);
    out[type] = row?.subjects !== null && row?.subjects !== undefined ? normalizeSubjects(row.subjects) : defaultSubjectDefs(type);
  }
  return out;
}

/** 一批關卡設定用到的組織單位、人員名稱:給自動取名與設定頁用。 */
export async function loadStepNames(defs: StepDef[]): Promise<{ orgName: Map<string, string>; userName: Map<string, string> }> {
  const orgIds = [...new Set(defs.flatMap((d) => (d.kind === "ORG_UNIT" ? [d.orgNodeId] : [])))];
  const userIds = [...new Set(defs.flatMap((d) => (d.kind === "USER" && d.userId ? [d.userId] : [])))];
  const [orgs, users] = await Promise.all([
    orgIds.length ? prisma.orgNode.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : [],
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
  ]);
  return { orgName: new Map(orgs.map((o) => [o.id, o.name])), userName: new Map(users.map((u) => [u.id, u.name])) };
}

/** 表單上預告簽核流程用:每一關的名稱與「超過多少元才簽」。 */
export async function describeDefs(defs: StepDef[]): Promise<{ label: string; amountOver: number | null }[]> {
  const names = await loadStepNames(defs);
  return defs.map((d) => ({
    label: stepDefLabel(d, { orgName: d.kind === "ORG_UNIT" ? names.orgName.get(d.orgNodeId) : null, userName: d.kind === "USER" ? names.userName.get(d.userId) : null }),
    amountOver: d.amountOver ?? null,
  }));
}

/**
 * 把每一關的「誰來簽」解析成人:
 * - 專案角色:這個專案(階段)上掛了那個角色的人。選了階段就看那個階段(分組)的角色,那裡沒有人再看這個專案其他分組
 *   (看板層級的角色已經複製進各分組)。
 * - 組織單位:那個單位的主管,加上組織架構圖上勾了「可代簽」的副主管。
 * - 直屬主管:申請人往上第 level 階主管(組織架構圖 / 使用者的主管欄位)。
 * - 指定人員:那一個人(帳號還在才算)。
 */
export async function resolveSteps(defs: StepDef[], ctx: { boardId: string; groupId: string | null; applicantId: string }): Promise<ResolvedStep[]> {
  const roles = [...new Set(defs.flatMap((d) => (d.kind === "ROLE" ? [d.role] : [])))];
  const orgIds = [...new Set(defs.flatMap((d) => (d.kind === "ORG_UNIT" ? [d.orgNodeId] : [])))];
  const needChain = defs.some((d) => d.kind === "SUPERVISOR");
  const [roleRows, orgNodes, orgRoles, chainUsers, names] = await Promise.all([
    roles.length ? prisma.groupRoleAssignment.findMany({ where: { role: { in: roles }, group: { boardId: ctx.boardId } }, select: { groupId: true, role: true, userId: true } }) : [],
    orgIds.length ? prisma.orgNode.findMany({ where: { id: { in: orgIds } }, select: { id: true, headId: true } }) : [],
    orgIds.length ? prisma.orgRole.findMany({ where: { nodeId: { in: orgIds }, canApprove: true }, select: { nodeId: true, userId: true } }) : [],
    needChain ? prisma.user.findMany({ select: { id: true, supervisorId: true } }) : [],
    loadStepNames(defs),
  ]);
  const chain = needChain ? managerChain(chainUsers, ctx.applicantId, MAX_SUPERVISOR_LEVEL) : [];

  return defs.map((def): ResolvedStep => {
    let holders: string[] = [];
    if (def.kind === "ROLE") {
      const mine = roleRows.filter((r) => r.role === def.role);
      const inGroup = ctx.groupId ? mine.filter((r) => r.groupId === ctx.groupId) : [];
      holders = [...new Set((inGroup.length > 0 ? inGroup : mine).map((r) => r.userId))];
    } else if (def.kind === "ORG_UNIT") {
      const node = orgNodes.find((n) => n.id === def.orgNodeId);
      holders = node ? [...new Set([...(node.headId ? [node.headId] : []), ...orgRoles.filter((r) => r.nodeId === node.id).map((r) => r.userId)])] : [];
    } else if (def.kind === "SUPERVISOR") {
      const boss = chain[(def.level ?? 1) - 1];
      holders = boss ? [boss] : [];
    } else if (def.userId && names.userName.has(def.userId)) {
      holders = [def.userId];
    }
    const label = stepDefLabel(def, { orgName: def.kind === "ORG_UNIT" ? names.orgName.get(def.orgNodeId) : null, userName: def.kind === "USER" ? names.userName.get(def.userId) : null });
    return { def, label, holders };
  });
}

/** 現在輪到這個人簽的申請單 id。 */
export async function pendingExpenseIdsFor(userId: string): Promise<string[]> {
  const rows = await prisma.expenseRequest.findMany({
    where: { status: "PENDING", steps: { some: { approverIds: { has: userId }, decision: null } } },
    orderBy: { submittedAt: "asc" },
    select: { id: true, status: true, steps: { select: { order: true, kind: true, approverIds: true, decision: true } } },
  });
  return rows.filter((r) => currentStep(r.steps)?.approverIds.includes(userId)).map((r) => r.id);
}

/** 核銷超過預估、等我再次同意的申請。 */
export async function pendingSettlementIdsFor(userId: string): Promise<string[]> {
  const rows = await prisma.expenseRequest.findMany({
    where: { status: "SETTLING", settleApproverIds: { has: userId } },
    orderBy: { updatedAt: "asc" },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** 專案花費總覽誰看得到:管理者在設定頁存的;沒存過就用預設(PMD 與 Project Leader 看自己專案的)。 */
export async function loadSpendViewConfig(): Promise<SpendViewConfig> {
  const row = await prisma.expenseSetting.findUnique({ where: { id: "global" }, select: { spendViewRoles: true, spendViewOrgIds: true, spendViewUserIds: true } });
  return row ? { roles: row.spendViewRoles, orgIds: row.spendViewOrgIds, userIds: row.spendViewUserIds } : DEFAULT_SPEND_VIEW;
}

/** 這個人在專案花費總覽能看哪些專案(全部或指定的幾個)。總經理 = 預設簽核流程最後一個指定人員。 */
export async function spendScopeFor(session: { userId: string; role: string }): Promise<SpendScope> {
  if (session.role === "ADMIN") return { all: true };
  const [config, defaults, heads, deputies, held] = await Promise.all([
    loadSpendViewConfig(),
    loadDefaultDefs(),
    prisma.orgNode.findMany({ where: { headId: session.userId }, select: { id: true } }),
    prisma.orgRole.findMany({ where: { userId: session.userId, canApprove: true }, select: { nodeId: true } }),
    prisma.groupRoleAssignment.findMany({ where: { userId: session.userId }, select: { role: true, group: { select: { boardId: true } } } }),
  ]);
  const gm = [...defaults].reverse().find((d) => d.kind === "USER" && d.userId);
  return spendScope({
    isAdmin: false,
    userId: session.userId,
    gmUserId: gm && gm.kind === "USER" ? gm.userId : null,
    config,
    leadsOrgIds: [...heads.map((h) => h.id), ...deputies.map((d) => d.nodeId)],
    heldRoles: held.map((h) => ({ boardId: h.group.boardId, role: h.role })),
  });
}

/** 輪到我簽的專案預算申請單。 */
export async function pendingBudgetIdsFor(userId: string): Promise<string[]> {
  const rows = await prisma.expenseBudgetRequest.findMany({
    where: { status: "PENDING", steps: { some: { approverIds: { has: userId }, decision: null } } },
    select: { id: true, status: true, steps: { select: { order: true, kind: true, approverIds: true, decision: true } } },
  });
  return rows.filter((r) => currentStep(r.steps)?.approverIds.includes(userId)).map((r) => r.id);
}

export async function countPendingExpense(userId: string): Promise<number> {
  const [steps, settlements, budgets] = await Promise.all([pendingExpenseIdsFor(userId), pendingSettlementIdsFor(userId), pendingBudgetIdsFor(userId)]);
  return steps.length + settlements.length + budgets.length;
}

/**
 * 核銷超過預估時再次同意的人:這張申請最後一關的簽核人;沒有就用預設流程裡指定的總經理(最後一個有選人的「指定人員」關卡)。
 * 申請人不簽自己的核銷。回傳空陣列 = 沒有別人能簽。
 */
export async function resolveSettlementApprovers(req: { applicantId: string | null; steps: { order: number; approverIds: string[] }[] }): Promise<string[]> {
  const last = [...req.steps].sort((a, b) => b.order - a.order)[0];
  const defaults = await loadDefaultDefs();
  const gm = [...defaults].reverse().find((d) => d.kind === "USER" && d.userId);
  return pickSettlementApprovers({ lastStepApproverIds: last?.approverIds ?? [], fallbackIds: gm && gm.kind === "USER" ? [gm.userId] : [], applicantId: req.applicantId });
}

/**
 * 這張申請在預算裡記帳的工作項(Commitment / Expense 都掛在工作項上):
 * 選了工作項就用它;沒選就是所選階段的第一個頂層項目,沒選階段就是整個專案的第一個。找不到回 null。
 */
export async function resolveLedgerItemId(
  req: { boardId: string; groupId: string | null; itemId: string | null },
  db: Pick<typeof prisma, "item"> = prisma
): Promise<string | null> {
  if (req.itemId) {
    const chosen = await db.item.findFirst({ where: { id: req.itemId, boardId: req.boardId, deletedAt: null }, select: { id: true } });
    if (chosen) return chosen.id;
  }
  const first = await db.item.findFirst({
    where: { boardId: req.boardId, deletedAt: null, parentId: null, ...(req.groupId ? { groupId: req.groupId } : {}) },
    orderBy: [{ group: { order: "asc" } }, { order: "asc" }],
    select: { id: true },
  });
  return first?.id ?? null;
}

/** 我看得到的申請:自己申請的、有我在簽核名單上的、管理者看全部。 */
export function expenseVisibleWhere(viewer: { userId: string; role: string }) {
  if (viewer.role === "ADMIN") return {};
  return { OR: [{ applicantId: viewer.userId }, { steps: { some: { approverIds: { has: viewer.userId } } } }, { settleApproverIds: { has: viewer.userId } }] };
}

/**
 * 核銷憑證(掛在「實際支出」上的附件)除了看得到那個看板的人,申請人、簽核的人、管理者也能看——
 * 簽核的人(直屬主管、總經理)不一定是專案成員,但要看得到憑證。給下載路由用。
 */
export async function canViewExpenseReceipt(expenseId: string | null, viewer: { userId: string; role: string }): Promise<boolean> {
  if (!expenseId) return false;
  const found = await prisma.expenseRequest.findFirst({ where: { expenseId, ...expenseVisibleWhere(viewer) }, select: { id: true } });
  return !!found;
}
