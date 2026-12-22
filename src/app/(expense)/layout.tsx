import type { ReactNode } from "react";
import { prisma } from "@/shared/lib/prisma";
import { requireExpenseSession, countPendingExpense, spendScopeFor } from "@/systems/expense/lib/expenseServer";
import { canViewAnySpend } from "@/systems/expense/lib/expenseSpend";
import { loadSystemAccess } from "@/shared/lib/systemAccessServer";
import { DialogProvider } from "@/shared/components/ui/DialogProvider";
import { ImpersonationBanner } from "@/shared/components/sidebar/ImpersonationBanner";
import { ExpenseSidebar } from "@/systems/expense/components/ExpenseSidebar";
import { HelpButton } from "@/shared/components/help/HelpButton";
import { ElementPicker } from "@/shared/components/help/ElementPicker";
import { ThemeSync } from "@/shared/components/ui/ThemeSync";
import { parseUiPrefs } from "@/shared/lib/uiPrefs";

/** 費用申請系統的外框:跟專案管理系統、ISSUE TRACKER 共用帳號與網址,有自己的側邊欄;沒有權限的人進不來。 */
export default async function ExpenseLayout({ children }: { children: ReactNode }) {
  const session = await requireExpenseSession();
  const [access, user, pending, spend] = await Promise.all([
    loadSystemAccess(session),
    prisma.user.findUnique({ where: { id: session.userId }, select: { avatarUrl: true, uiPrefs: true } }),
    countPendingExpense(session.userId),
    spendScopeFor(session),
  ]);

  return (
    <DialogProvider>
      <ThemeSync serverTheme={parseUiPrefs(user?.uiPrefs).theme ?? null} impersonating={!!session.impersonatorId} />
      <div className="flex h-screen w-full flex-col">
        {session.impersonatorId && <ImpersonationBanner name={session.name} adminName={session.impersonatorName ?? ""} delegation={!!session.delegation} />}
        <div className="flex min-h-0 w-full flex-1 flex-col md:flex-row">
          <ExpenseSidebar
            userName={session.name}
            isAdmin={session.role === "ADMIN"}
            avatarUrl={user?.avatarUrl ?? null}
            impersonating={!!session.impersonatorId}
            canSwitchToPm={access.pm}
            canSwitchToIssues={access.issues}
            canSwitchToMaterials={access.materials}
            pendingApprovals={pending}
            canViewSpend={canViewAnySpend(spend)}
          />
          <div className="min-h-0 flex-1 overflow-auto bg-neutral-50 pb-16 dark:bg-neutral-800">{children}</div>
          <HelpButton isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
          <ElementPicker isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
        </div>
      </div>
    </DialogProvider>
  );
}
