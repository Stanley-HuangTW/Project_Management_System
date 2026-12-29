"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, ClipboardCheck, FilePlus2, Landmark, FolderKanban, LifeBuoy, ListChecks, ListTree, Package, PiggyBank, Receipt, Settings2 } from "lucide-react";
import { Avatar } from "@/shared/components/ui/Avatar";
import { NotificationBell } from "@/shared/components/notifications/NotificationBell";
import { ProfileModal } from "@/shared/components/sidebar/ProfileModal";
import { logout } from "@/shared/actions/auth";

/** 費用申請系統的側邊欄:導覽、使用者選單(個人資料、切換系統、登出)。手機版變成上方一列。 */
export function ExpenseSidebar({
  userName,
  isAdmin,
  avatarUrl,
  impersonating,
  canSwitchToPm,
  canSwitchToIssues,
  canSwitchToMaterials = false,
  pendingApprovals = 0,
  canViewSpend = false,
}: {
  userName: string;
  isAdmin: boolean;
  avatarUrl: string | null;
  impersonating: boolean;
  canSwitchToPm: boolean;
  canSwitchToIssues: boolean;
  canSwitchToMaterials?: boolean;
  /** 輪到我簽的申請有幾張。 */
  pendingApprovals?: number;
  /** 看得到專案花費總覽(管理者、總經理,或管理者在設定頁指定的角色 / 單位主管 / 人)。 */
  canViewSpend?: boolean;
}) {
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = useState(false);

  const link = (active: boolean) =>
    `flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${
      active
        ? "bg-amber-50 font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
        : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
    }`;

  return (
    <aside className="flex shrink-0 flex-col border-b border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900 md:w-56 md:border-b-0 md:border-r">
      <div className="flex items-center gap-2 px-4 py-3">
        <Receipt size={18} className="text-amber-600" />
        <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">費用申請系統</span>
      </div>

      <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-1 md:flex-col md:overflow-visible" data-testid="expense-nav">
        <Link href="/expense" className={link(pathname === "/expense")} data-testid="expense-list-link">
          <ListChecks size={15} /> <span className="whitespace-nowrap">我的申請</span>
        </Link>
        <Link href="/expense/new" className={link(pathname === "/expense/new")} data-testid="expense-new-link">
          <FilePlus2 size={15} /> <span className="whitespace-nowrap">新增申請</span>
        </Link>
        <Link href="/expense/budget" className={link(pathname.startsWith("/expense/budget"))} data-testid="expense-budget-link">
          <Landmark size={15} /> <span className="whitespace-nowrap">預算申請</span>
        </Link>
        <Link href="/expense/approvals" className={link(pathname.startsWith("/expense/approvals"))} data-testid="expense-approvals-link">
          <ClipboardCheck size={15} /> <span className="whitespace-nowrap">待我簽核</span>
          {pendingApprovals > 0 && (
            <span className="ml-auto rounded-full bg-red-500 px-1.5 text-[10px] font-medium text-white" data-testid="expense-approvals-count">
              {pendingApprovals}
            </span>
          )}
        </Link>
        {canViewSpend && (
          <Link href="/expense/projects" className={link(pathname.startsWith("/expense/projects"))} data-testid="expense-projects-link">
            <PiggyBank size={15} /> <span className="whitespace-nowrap">專案花費</span>
          </Link>
        )}
        {isAdmin && (
          <>
            <Link href="/expense/all" className={link(pathname.startsWith("/expense/all"))} data-testid="expense-all-link">
              <ListTree size={15} /> <span className="whitespace-nowrap">全部申請</span>
            </Link>
            <Link href="/expense/settings" className={link(pathname.startsWith("/expense/settings"))} data-testid="expense-settings-link">
              <Settings2 size={15} /> <span className="whitespace-nowrap">簽核設定</span>
            </Link>
          </>
        )}
        <Link href="/expense/manual" className={link(pathname.startsWith("/expense/manual"))} data-testid="expense-manual-link">
          <BookOpen size={15} /> <span className="whitespace-nowrap">使用手冊</span>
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
              {isAdmin && <span className="block text-[10px] text-neutral-400">管理者</span>}
            </span>
          </button>
          <NotificationBell />
        </div>
        {canSwitchToPm && (
          <Link
            href="/boards"
            data-testid="expense-switch-to-pm"
            className="mb-1 flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-blue-700 hover:bg-neutral-100 dark:text-blue-400 dark:hover:bg-neutral-800"
          >
            <FolderKanban size={13} /> 切換到專案管理系統
          </Link>
        )}
        {canSwitchToMaterials && (
          <Link
            href="/materials"
            data-testid="expense-switch-to-materials"
            className="mb-1 flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-medium text-violet-700 hover:bg-neutral-100 dark:text-violet-400 dark:hover:bg-neutral-800"
          >
            <Package size={13} /> 切換到物料採購系統
          </Link>
        )}
        {canSwitchToIssues && (
          <Link
            href="/issues"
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
