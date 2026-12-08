import Link from "next/link";
import { listMyPendingExpenseSignatures } from "@/systems/expense/actions/expense";
import { ExpenseActions } from "@/systems/expense/components/ExpenseActions";
import { ExpenseSteps, StatusBadge, money } from "@/systems/expense/components/expenseUi";

/** 待我簽核:輪到我這一關的費用申請(前面的關沒簽完的,還輪不到我)。 */
export default async function ExpenseApprovalsPage() {
  const rows = await listMyPendingExpenseSignatures();
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6" data-expense-approvals>
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">待我簽核</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">只列出已經輪到你這一關的申請。核准後換下一關簽;退回要寫原因,申請人修改後可以重新送出。</p>
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">目前沒有等你簽的申請。</p>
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
