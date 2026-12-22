"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes, FolderKanban, LifeBuoy, Package, Receipt, Store } from "lucide-react";
import { Avatar } from "@/shared/components/ui/Avatar";
import { NotificationBell } from "@/shared/components/notifications/NotificationBell";
import { ProfileModal } from "@/shared/components/sidebar/ProfileModal";
import { logout } from "@/shared/actions/auth";
import { MATERIALS_ROLE_LABELS, type MaterialsRole } from "@/shared/lib/userSystemRoles";

/** 物料採購系統的側邊欄:導覽、使用者選單(個人資料、切換系統、登出)。手機版變成上方一列。 */
export function MaterialsSidebar({
  userName,
  isAdmin,
  role,
  avatarUrl,
  impersonating,
  canSwitchToPm,
  canSwitchToIssues,
  canSwitchToExpense,
}: {
  userName: string;
  isAdmin: boolean;
  role: MaterialsRole;
  avatarUrl: string | null;
  impersonating: boolean;
  canSwitchToPm: boolean;
  canSwitchToIssues: boolean;
  canSwitchToExpense: boolean;
}) {
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = useState(false);

  const link = (active: boolean) =>
    `flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${
      active
        ? "bg-violet-50 font-medium text-violet-800 dark:bg-violet-900/30 dark:text-violet-200"
        : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
    }`;

  return (
    <aside className="flex shrink-0 flex-col border-b border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900 md:w-56 md:border-b-0 md:border-r">
      <div className="flex items-center gap-2 px-4 py-3">
        <Package size={18} className="text-violet-600" />
        <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">物料採購系統</span>
      </div>

      <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-1 md:flex-col md:overflow-visible" data-testid="materials-nav">
        <Link href="/materials/parts" className={link(pathname.startsWith("/materials/parts"))} data-testid="materials-parts-link">
          <Boxes size={15} /> <span className="whitespace-nowrap">料號</span>
        </Link>
        <Link href="/materials/vendors" className={link(pathname.startsWith("/materials/vendors"))} data-testid="materials-vendors-link">
          <Store size={15} /> <span className="whitespace-nowrap">廠商</span>
        </Link>
      </nav>

      <div className="border-t border-neutral-200 px-4 py-3 dark:border-neutral-700">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            title="個人資料、照片、密碼"
            className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 outline-none hover:bg-neutral-100 focus:ring-1 focus:ring-blue-400 dark:hover:bg-neutral-800"
          >
            <Avatar name={userName} avatarUrl={avatarUrl} size={22} />
            <span className="min-w-0 truncate text-left text-xs text-neutral-500 dark:text-neutral-400">
              {userName}
              <span className="block text-[10px] text-neutral-400">{isAdmin ? "管理者" : MATERIALS_ROLE_LABELS[role]}</span>
            </span>
          </button>
          <NotificationBell />
        </div>
        {canSwitchToPm && (
          <Link
            href="/boards"
            data-testid="materials-switch-to-pm"
            className="mb-1 flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-blue-700 hover:bg-neutral-100 dark:text-blue-400 dark:hover:bg-neutral-800"
          >
            <FolderKanban size={13} /> 切換到專案管理系統
          </Link>
        )}
        {canSwitchToExpense && (
          <Link
            href="/expense"
            data-testid="materials-switch-to-expense"
            className="mb-1 flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-amber-700 hover:bg-neutral-100 dark:text-amber-400 dark:hover:bg-neutral-800"
          >
            <Receipt size={13} /> 切換到費用申請系統
          </Link>
        )}
        {canSwitchToIssues && (
          <Link
            href="/issues"
            data-testid="materials-switch-to-issues"
            className="mb-2 flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-emerald-700 hover:bg-neutral-100 dark:text-emerald-400 dark:hover:bg-neutral-800"
          >
            <LifeBuoy size={13} /> 切換到 ISSUE TRACKER
          </Link>
        )}
        <form action={logout}>
          <button type="submit" className="text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100">
            登出
          </button>
        </form>
      </div>
      <ProfileModal userName={userName} avatarUrl={avatarUrl} isAdmin={isAdmin} impersonating={impersonating} open={profileOpen} onOpenChange={setProfileOpen} />
    </aside>
  );
}
