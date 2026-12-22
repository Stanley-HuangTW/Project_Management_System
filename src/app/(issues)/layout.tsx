import type { ReactNode } from "react";
import { prisma } from "@/shared/lib/prisma";
import { requireIssueSession } from "@/systems/issues/lib/issueServer";
import { loadSystemAccess } from "@/shared/lib/systemAccessServer";
import { DialogProvider } from "@/shared/components/ui/DialogProvider";
import { ImpersonationBanner } from "@/shared/components/sidebar/ImpersonationBanner";
import { IssueSidebar } from "@/systems/issues/components/IssueSidebar";
import { countPendingForUser } from "@/systems/issues/lib/issueApprovalServer";
import { HelpButton } from "@/shared/components/help/HelpButton";
import { ElementPicker } from "@/shared/components/help/ElementPicker";
import { ThemeSync } from "@/shared/components/ui/ThemeSync";
import { parseUiPrefs } from "@/shared/lib/uiPrefs";

/** ISSUE TRACKER 的外框:跟專案管理系統共用帳號與網址,有自己的側邊欄;沒有權限的人進不來。 */
export default async function IssuesLayout({ children }: { children: ReactNode }) {
  const { session, role } = await requireIssueSession();
  const [access, user, feedbackOpen, pendingApprovals] = await Promise.all([
    loadSystemAccess(session),
    prisma.user.findUnique({ where: { id: session.userId }, select: { avatarUrl: true, uiPrefs: true } }),
    // 管理者:還沒處理的使用者回報有幾則(側邊欄「使用者回報」旁邊標數字)。
    session.role === "ADMIN" ? prisma.userFeedback.count({ where: { status: "OPEN" } }) : Promise.resolve(0),
    // 等我簽核的案件簽核有幾張(側邊欄「待我簽核」旁邊標數字)。
    countPendingForUser(session.userId),
  ]);

  return (
    <DialogProvider>
      <ThemeSync serverTheme={parseUiPrefs(user?.uiPrefs).theme ?? null} impersonating={!!session.impersonatorId} />
      <div className="flex h-screen w-full flex-col">
        {session.impersonatorId && <ImpersonationBanner name={session.name} adminName={session.impersonatorName ?? ""} delegation={!!session.delegation} />}
        <div className="flex min-h-0 w-full flex-1 flex-col md:flex-row">
          <IssueSidebar
            userName={session.name}
            isAdmin={session.role === "ADMIN"}
            issueRole={role}
            avatarUrl={user?.avatarUrl ?? null}
            impersonating={!!session.impersonatorId}
            canSwitchToPm={access.pm}
            canSwitchToExpense={access.expense}
            canSwitchToMaterials={access.materials}
            feedbackOpen={feedbackOpen}
            pendingApprovals={pendingApprovals}
          />
          <div className="min-h-0 flex-1 overflow-auto bg-neutral-50 pb-16 dark:bg-neutral-800">{children}</div>
          <HelpButton isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
          <ElementPicker isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
        </div>
      </div>
    </DialogProvider>
  );
}
