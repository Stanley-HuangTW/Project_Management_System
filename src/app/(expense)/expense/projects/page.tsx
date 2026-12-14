import Link from "next/link";
import { redirect } from "next/navigation";
import { requireExpenseSession, spendScopeFor } from "@/systems/expense/lib/expenseServer";
import { canViewAnySpend } from "@/systems/expense/lib/expenseSpend";
import { getExpenseProjectOverview } from "@/systems/expense/actions/expense";
import { money } from "@/systems/expense/components/expenseUi";

/** 專案花費:每個專案目前花多少錢、已承諾多少、還有多少預算;數字跟專案管理系統的預算頁同一份帳。管理者與總經理看全部,其他人看管理者在設定頁指定的(預設是自己擔任 PMD / Project Leader 的專案)。 */
export default async function ExpenseProjectsPage() {
  const session = await requireExpenseSession();
  const scope = await spendScopeFor(session);
  if (!canViewAnySpend(scope)) redirect("/expense");
  const isAdmin = session.role === "ADMIN";
  const rows = await getExpenseProjectOverview();
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + pick(r), 0);
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6" data-expense-projects>
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">專案花費</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
        各專案的核准預算、已核准・尚未發生(總經理同意了、還沒向 ERP 請款核銷的預估,預算頁叫「已承諾」)、已發生(已向 ERP 請款、核銷的實際支出)與剩餘,只算費用類別(差旅、材料、治具 / 模具、委外、認證、其他),不含人力。跟專案管理系統預算頁是同一份帳;簽核中的申請還沒算進預算,另外列出。
      </p>
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">還沒有專案編了費用預算、或有費用申請。</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              <tr>
                <th className="px-3 py-2 text-left font-medium">專案</th>
                <th className="px-3 py-2 text-right font-medium">核准預算</th>
                <th className="px-3 py-2 text-right font-medium" title="總經理已同意、費用尚未發生(預估,還沒向 ERP 請款)">已核准・尚未發生</th>
                <th className="px-3 py-2 text-right font-medium" title="已向公司 ERP 請款、核銷後的實際支出">已發生</th>
                <th className="px-3 py-2 text-right font-medium">剩餘</th>
                <th className="px-3 py-2 text-right font-medium">使用率</th>
                <th className="px-3 py-2 text-right font-medium">簽核中的申請</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
              {rows.map((r) => (
                <tr key={r.boardId} data-project-row={r.boardId} className={r.isOver ? "bg-red-50/60 dark:bg-red-950/20" : ""}>
                  <td className="max-w-[260px] truncate px-3 py-2 text-neutral-900 dark:text-neutral-100" title={r.boardName}>
                    {r.boardName}
                    {r.noBudget && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">還沒編預算</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.budget)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.committed)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.spent)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums font-medium ${r.isOver ? "text-red-600" : "text-green-700 dark:text-green-400"}`} data-remaining>
                    {r.noBudget ? "—" : money(r.remaining)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-600 dark:text-neutral-300">{r.usedPct === null ? "—" : `${r.usedPct}%`}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-600 dark:text-neutral-300">
                    {r.pendingCount > 0 ? `${r.pendingCount} 件 / ${money(r.pendingAmount)}` : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-xs">
                    {isAdmin && (
                      <>
                        <Link href={`/expense/all?board=${r.boardId}`} className="text-blue-700 hover:underline dark:text-blue-400">
                          申請
                        </Link>
                        <span className="mx-1 text-neutral-300">·</span>
                      </>
                    )}
                    <Link href={`/boards/${r.boardId}?view=budget`} className="text-blue-700 hover:underline dark:text-blue-400">
                      預算頁
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-neutral-50 text-sm font-medium dark:bg-neutral-800">
              <tr>
                <td className="px-3 py-2">合計</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => r.budget))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => r.committed))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => r.spent))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(sum((r) => (r.noBudget ? 0 : r.remaining)))}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
