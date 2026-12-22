import type { ReactNode } from "react";
import { prisma } from "@/shared/lib/prisma";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { countMaterialsBadge } from "@/systems/materials/lib/requestsServer";
import { canEditMasterData } from "@/systems/materials/lib/materials";
import { loadSystemAccess } from "@/shared/lib/systemAccessServer";
import { DialogProvider } from "@/shared/components/ui/DialogProvider";
import { ImpersonationBanner } from "@/shared/components/sidebar/ImpersonationBanner";
import { MaterialsSidebar } from "@/systems/materials/components/MaterialsSidebar";
import { HelpButton } from "@/shared/components/help/HelpButton";
import { ElementPicker } from "@/shared/components/help/ElementPicker";
import { ThemeSync } from "@/shared/components/ui/ThemeSync";
import { parseUiPrefs } from "@/shared/lib/uiPrefs";

/** 物料採購系統的外框:跟其他系統共用帳號與網址,有自己的側邊欄;沒有權限的人進不來。 */
export default async function MaterialsLayout({ children }: { children: ReactNode }) {
  const { session, role } = await requireMaterialsSession();
  const [access, user, badge] = await Promise.all([
    loadSystemAccess(session),
    prisma.user.findUnique({ where: { id: session.userId }, select: { avatarUrl: true, uiPrefs: true } }),
    countMaterialsBadge(session, role),
  ]);

  return (
    <DialogProvider>
      <ThemeSync serverTheme={parseUiPrefs(user?.uiPrefs).theme ?? null} impersonating={!!session.impersonatorId} />
      <div className="flex h-screen w-full flex-col">
        {session.impersonatorId && <ImpersonationBanner name={session.name} adminName={session.impersonatorName ?? ""} delegation={!!session.delegation} />}
        <div className="flex min-h-0 w-full flex-1 flex-col md:flex-row">
          <MaterialsSidebar
            userName={session.name}
            isAdmin={session.role === "ADMIN"}
            role={role}
            avatarUrl={user?.avatarUrl ?? null}
            impersonating={!!session.impersonatorId}
            canSwitchToPm={access.pm}
            canSwitchToIssues={access.issues}
            canSwitchToExpense={access.expense}
            canBuy={canEditMasterData(role)}
            badge={badge}
          />
          <div className="min-h-0 flex-1 overflow-auto bg-neutral-50 pb-16 dark:bg-neutral-800">{children}</div>
          <HelpButton isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
          <ElementPicker isAdmin={session.role === "ADMIN"} impersonating={!!session.impersonatorId} />
        </div>
      </div>
    </DialogProvider>
  );
}
