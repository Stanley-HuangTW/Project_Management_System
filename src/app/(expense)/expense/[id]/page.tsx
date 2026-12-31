import Link from "next/link";
import { notFound } from "next/navigation";
import { getExpenseApprovalBudget, getExpenseBudgetCheck, getExpenseFormContext, getExpenseRequest, getExpenseSubjects } from "@/systems/expense/actions/expense";
import { ExpenseForm } from "@/systems/expense/components/ExpenseForm";
import { ExpenseActions } from "@/systems/expense/components/ExpenseActions";
import { PhaseBudgetPanel } from "@/systems/expense/components/PhaseBudgetPanel";
import { ApprovalBudgetPanel } from "@/systems/expense/components/ApprovalBudgetPanel";
import { ExpenseSettleForm } from "@/systems/expense/components/ExpenseSettleForm";
import { ExpenseReceipts } from "@/systems/expense/components/ExpenseReceipts";
import { ExpenseFacts, ExpenseSteps, ExpenseStages, SignHistory, StatusBadge, money } from "@/systems/expense/components/expenseUi";

/** 一張申請單:內容、簽核紀錄、動作。申請人修改草稿 / 被退回的申請時顯示表單。 */
export default async function ExpenseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { id } = await params;
  const { edit } = await searchParams;
  const request = await getExpenseRequest(id);
  if (!request) notFound();

  if (request.canEdit && edit) {
    const context = await getExpenseFormContext();
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <h1 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-neutral-100">修改 {request.numberLabel}</h1>
        {request.history.length > 0 && (
          <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900 dark:bg-amber-950/30">
            <SignHistory history={request.history} />
          </div>
        )}
        <ExpenseForm context={context} initial={request} />
      </div>
    );
  }

  const [budgetCheck, approvalBudget] = await Promise.all([getExpenseBudgetCheck(request.id), getExpenseApprovalBudget(request.id)]);
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6" data-expense-detail={request.id}>
      <div>
        <Link href="/expense" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
          ← 回我的申請
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {request.numberLabel} · {request.title}
          </h1>
          <StatusBadge status={request.status} />
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          {request.typeLabel} · 預估 {money(request.amount)}{request.status === "SETTLED" && request.actualAmount !== null ? ` · 已發生 ${money(request.actualAmount)}` : ""}
        </p>
      </div>

      <ExpenseActions request={request} />

      {request.canSettle && <ExpenseSettleForm request={request} subjects={await getExpenseSubjects(request.type)} />}

      {budgetCheck && (
        <PhaseBudgetPanel
          phaseName={budgetCheck.phaseName}
          categoryLabel={budgetCheck.categoryLabel}
          check={budgetCheck.check}
          warning={budgetCheck.warning}
          linked={budgetCheck.linked}
          addHref={budgetCheck.addHref}
          thisLabel={request.status === "DRAFT" || request.status === "PENDING" || request.status === "REJECTED" ? "這張預估" : "這張(已計入)"}
        />
      )}
      {approvalBudget && <ApprovalBudgetPanel data={approvalBudget} />}
      <ExpenseStages request={request} />

      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">申請內容</h2>
        <ExpenseFacts request={request} />
      </section>

      {request.status === "SETTLED" && <ExpenseReceipts request={request} />}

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
