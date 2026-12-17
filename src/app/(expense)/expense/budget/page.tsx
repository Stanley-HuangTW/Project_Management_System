import Link from "next/link";
import { listExpenseBudgetRequests } from "@/systems/expense/actions/expenseBudget";
import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { ExpenseBudgetActions } from "@/systems/expense/components/ExpenseBudgetActions";
import { StatusBadge, StepProgress, money } from "@/systems/expense/components/expenseUi";

/** 預算申請:第 1 階段 —— 專案的 PMD / Project Leader 把整案的預估(NRE 報價、人力表、BOM)請老闆同意,核准後才變成核准預算。 */
export default async function ExpenseBudgetListPage() {
  const session = await requireExpenseSession();
  const rows = await listExpenseBudgetRequests(session.role === "ADMIN" ? "all" : "mine");
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6" data-expense-budget-list>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">預算申請</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            第 1 階段:專案的 PMD / Project Leader 把整案各階段的預估(NRE 報價單、人力表的人力、樣機 BOM 的材料)打包請老闆同意,最後一關核准後才寫進專案的核准預算。各項費用發生前的申請(第 2 階段)在「我的申請」。
          </p>
        </div>
        <Link href="/expense/budget/new" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
          新增預算申請
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">還沒有預算申請。專案的 PMD / Project Leader 可以按「新增預算申請」。</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
          <table className="w-full min-w-[720px] text-sm" data-expense-budget-table>
            <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              <tr>
                <th className="px-3 py-2 text-left font-medium">單號</th>
                <th className="px-3 py-2 text-left font-medium">專案</th>
                <th className="px-3 py-2 text-left font-medium">申請人</th>
                <th className="px-3 py-2 text-right font-medium">增減合計</th>
                <th className="px-3 py-2 text-left font-medium">狀態</th>
                <th className="px-3 py-2 text-left font-medium">簽核進度</th>
                <th className="px-3 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
              {rows.map((r) => (
                <tr key={r.id} data-budget-row={r.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    <Link href={`/expense/budget/${r.id}`} className="text-neutral-600 hover:text-blue-600 dark:text-neutral-300">
                      {r.numberLabel}
                    </Link>
                  </td>
                  <td className="max-w-[260px] truncate px-3 py-2 text-neutral-900 dark:text-neutral-100">{r.boardName}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">{r.applicantName ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(r.total)}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-2">
                    <StepProgress steps={r.steps} status={r.status} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <ExpenseBudgetActions request={r} cancelOnly />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
