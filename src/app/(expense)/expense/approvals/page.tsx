import Link from "next/link";
import { getExpenseBudgetCheck, listMyPendingExpenseSignatures } from "@/systems/expense/actions/expense";
import { PhaseBudgetPanel } from "@/systems/expense/components/PhaseBudgetPanel";
import { listMyPendingBudgetSignatures } from "@/systems/expense/actions/expenseBudget";
import { ExpenseBudgetActions } from "@/systems/expense/components/ExpenseBudgetActions";
import { ExpenseActions } from "@/systems/expense/components/ExpenseActions";
import { ExpenseSteps, SignHistory, StatusBadge, money } from "@/systems/expense/components/expenseUi";

/** 待我簽核:輪到我這一關的費用申請(前面的關沒簽完的,還輪不到我)。 */
export default async function ExpenseApprovalsPage() {
  const [rows, budgets] = await Promise.all([listMyPendingExpenseSignatures(), listMyPendingBudgetSignatures()]);
  // 每張要簽的申請,在它的預算階段 × 類別上的預算對照(超過會標紅,簽核的人看得到)。
  const checks = new Map((await Promise.all(rows.map(async (r) => [r.id, await getExpenseBudgetCheck(r.id)] as const))).flatMap(([id, c]) => (c ? [[id, c] as const] : [])));
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6" data-expense-approvals>
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">待我簽核</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">只列出已經輪到你這一關的申請。核准後換下一關簽;退回要寫原因,可以退回前一關重看,或退回申請人修改後重新送出。</p>
      {budgets.length > 0 && (
        <section className="mb-6 space-y-3" data-expense-pending-budgets>
          <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">專案預算申請({budgets.length})</h2>
          {budgets.map((b) => (
            <article key={b.id} data-budget-pending={b.id} className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Link href={`/expense/budget/${b.id}`} className="text-sm font-semibold text-neutral-900 hover:text-blue-600 dark:text-neutral-100">
                  {b.numberLabel} · {b.boardName}
                </Link>
                <StatusBadge status={b.status} />
              </div>
              <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                {b.applicantName ?? "—"} · 共 {b.lines.length} 列 · 帶入核准預算的增減合計 {money(b.total)}
              </p>
              {b.note && <p className="mb-2 whitespace-pre-wrap text-sm text-neutral-700 dark:text-neutral-200">{b.note}</p>}
              <div className="mb-3">
                <ExpenseSteps request={b} />
              </div>
              {b.history.length > 1 && (
                <div className="mb-3">
                  <SignHistory history={b.history} />
                </div>
              )}
              <ExpenseBudgetActions request={b} />
            </article>
          ))}
        </section>
      )}
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">目前沒有等你簽的費用申請。</p>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <article key={r.id} data-expense-pending={r.id} className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Link href={`/expense/${r.id}`} className="text-sm font-semibold text-neutral-900 hover:text-blue-600 dark:text-neutral-100">
                  {r.numberLabel} · {r.title}
                </Link>
                <StatusBadge status={r.status} />
              </div>
              <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                {r.applicantName ?? "—"} · {r.typeLabel} · {money(r.amount)} · {r.boardName}
                {r.groupName ? ` / ${r.groupName}` : ""} · 費用產生日 {r.costDate}
              </p>
              {r.purpose && <p className="mb-2 whitespace-pre-wrap text-sm text-neutral-700 dark:text-neutral-200">{r.purpose}</p>}
              {checks.get(r.id) && (
                <div className="mb-3">
                  <PhaseBudgetPanel
                    phaseName={checks.get(r.id)!.phaseName}
                    categoryLabel={checks.get(r.id)!.categoryLabel}
                    check={checks.get(r.id)!.check}
                    warning={checks.get(r.id)!.warning}
                    linked={checks.get(r.id)!.linked}
                    addHref={checks.get(r.id)!.addHref}
                  />
                </div>
              )}
              <div className="mb-3">
                <ExpenseSteps request={r} />
              </div>
              <ExpenseActions request={r} compact />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
