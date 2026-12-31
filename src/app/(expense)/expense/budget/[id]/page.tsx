import Link from "next/link";
import { notFound } from "next/navigation";
import { getExpenseBudgetRequest } from "@/systems/expense/actions/expenseBudget";
import { BudgetLinesTable } from "@/systems/expense/components/ExpenseBudgetView";
import { ExpenseBudgetActions } from "@/systems/expense/components/ExpenseBudgetActions";
import { ExpenseBudgetExportButton } from "@/systems/expense/components/ExpenseBudgetExportButton";
import { ExpenseSteps, SignHistory, StatusBadge } from "@/systems/expense/components/expenseUi";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";

/** 一張專案預算申請單:明細(送出當下的快照)、簽核紀錄、動作。 */
export default async function ExpenseBudgetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const request = await getExpenseBudgetRequest(id);
  if (!request) notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6" data-expense-budget-detail={request.id}>
      <div>
        <Link href="/expense/budget" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
          ← 回預算申請
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {request.numberLabel} · {request.boardName}
          </h1>
          <StatusBadge status={request.status} />
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          專案預算申請 · {request.applicantName ?? "—"} · {taipeiDateTime(request.submittedAt).slice(0, 16)}
          {request.status === "APPROVED" && " · 已帶入專案的核准預算"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ExpenseBudgetActions request={request} />
        <ExpenseBudgetExportButton id={request.id} />
      </div>
      {request.note && <p className="whitespace-pre-wrap rounded-md bg-neutral-50 px-3 py-2 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">{request.note}</p>}
      <BudgetLinesTable lines={request.lines} />
      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">簽核</h2>
        <ExpenseSteps request={request} />
        {request.history.length > 0 && (
          <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-neutral-800">
            <SignHistory history={request.history} />
          </div>
        )}
      </section>
    </div>
  );
}
