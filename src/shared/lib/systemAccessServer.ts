import { prisma } from "@/shared/lib/prisma";
import type { SessionPayload } from "@/shared/lib/jwt";
import { effectiveIssueRole, systemAccess, type SystemAccess } from "./systemAccess";
import type { IssueRole } from "./userSystemRoles";

/**
 * 這個人能進哪些系統。每次現查資料庫(跟 getSession 刷新角色同一個理由:管理者調整權限要立刻生效,
 * 不能等對方重新登入)。不在 "use server" 檔案裡:那裡的匯出都會變成對外的 Server Action。
 */
export async function loadSystemAccess(session: SessionPayload): Promise<SystemAccess & { issueRole: IssueRole | null }> {
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { role: true, pmAccess: true, issueRole: true, expenseAccess: true, materialsRole: true },
  });
  if (!user) return { pm: false, issues: false, expense: false, materials: false, issueRole: null };
  return { ...systemAccess(user), issueRole: effectiveIssueRole(user) };
}
