import Link from "next/link";
import { notFound } from "next/navigation";
import { getExpenseFormContext, getExpenseRequest } from "@/lib/actions/expense";
import { ExpenseForm } from "@/components/expense/ExpenseForm";
import { ExpenseActions } from "@/components/expense/ExpenseActions";
import { ExpenseSettleForm } from "@/components/expense/ExpenseSettleForm";
import { ExpenseReceipts } from "@/components/expense/ExpenseReceipts";
import { ExpenseFacts, ExpenseSteps, StatusBadge, money } from "@/components/expense/expenseUi";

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
        <ExpenseForm context={context} initial={request} />
      </div>
    );
  }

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
          {request.typeLabel} · {money(request.amount)}
        </p>
      </div>

      <ExpenseActions request={request} />

      {request.canSettle && <ExpenseSettleForm request={request} />}

      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">申請內容</h2>
        <ExpenseFacts request={request} />
      </section>

      {request.status === "SETTLED" && <ExpenseReceipts request={request} />}

      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">簽核</h2>
        <ExpenseSteps request={request} />
      </section>
    </div>
  );
}
