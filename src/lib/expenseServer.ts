import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, requireSession } from "@/lib/session";
import type { SessionPayload } from "@/lib/jwt";
import { UserError } from "@/lib/userError";
import {
  EXPENSE_TYPES,
  currentStep,
  defaultTypeSetting,
  normalizeSteps,
  type ExpenseRequestType,
  type ExpenseTypeSetting,
  type StepHolders,
} from "@/lib/expense";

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

/** 每一種申請的設定(資料庫裡沒有的類型用預設)。 */
export async function loadTypeSettings(): Promise<Record<ExpenseRequestType, ExpenseTypeSetting>> {
  const rows = await prisma.expenseTypeConfig.findMany();
  const out = {} as Record<ExpenseRequestType, ExpenseTypeSetting>;
  for (const type of EXPENSE_TYPES) {
    const row = rows.find((r) => r.type === type);
    out[type] = row ? { steps: normalizeSteps(row.steps), gmThreshold: row.gmThreshold } : defaultTypeSetting();
  }
  return out;
}

export async function loadGmUserId(): Promise<string | null> {
  return (await prisma.expenseSetting.findUnique({ where: { id: "global" } }))?.gmUserId ?? null;
}

/**
 * 這張申請的各關誰能簽:
 * - PM / PL:這個專案(階段)上掛 PMD / Team Leader 角色的人。選了階段就看那個階段(分組)的角色,
 *   那裡沒有人再看這個專案其他分組(看板層級的角色已經複製進各分組)。
 * - SUPERVISOR:申請人的直屬主管。
 * - GM:設定頁指定的總經理。
 */
export async function loadStepHolders(args: { boardId: string; groupId: string | null; applicantId: string }): Promise<StepHolders> {
  const { boardId, groupId, applicantId } = args;
  const [applicant, gmUserId, roles] = await Promise.all([
    prisma.user.findUnique({ where: { id: applicantId }, select: { supervisorId: true } }),
    loadGmUserId(),
    prisma.groupRoleAssignment.findMany({
      where: { role: { in: ["PMD", "TEAM_LEADER"] }, group: { boardId } },
      select: { groupId: true, role: true, userId: true },
    }),
  ]);
  const pick = (role: "PMD" | "TEAM_LEADER") => {
    const mine = roles.filter((r) => r.role === role);
    const inGroup = groupId ? mine.filter((r) => r.groupId === groupId) : [];
    return [...new Set((inGroup.length > 0 ? inGroup : mine).map((r) => r.userId))];
  };
  return {
    PM: pick("PMD"),
    PL: pick("TEAM_LEADER"),
    SUPERVISOR: applicant?.supervisorId ? [applicant.supervisorId] : [],
    GM: gmUserId ? [gmUserId] : [],
  };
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

export async function countPendingExpense(userId: string): Promise<number> {
  return (await pendingExpenseIdsFor(userId)).length;
}
