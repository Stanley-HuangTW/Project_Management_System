import { getExpenseFormContext, getExpenseNrePrefill } from "@/systems/expense/actions/expense";
import { ExpenseForm } from "@/systems/expense/components/ExpenseForm";

/** 新增費用申請。專案管理系統 NRE 報價單的「申請」會帶 ?nreLineId=…:在伺服器端查那一列報價預填。 */
export default async function NewExpensePage({ searchParams }: { searchParams: Promise<{ nreLineId?: string }> }) {
  const { nreLineId } = await searchParams;
  const [context, nre] = await Promise.all([getExpenseFormContext(), nreLineId ? getExpenseNrePrefill(nreLineId) : Promise.resolve({} as Awaited<ReturnType<typeof getExpenseNrePrefill>>)]);
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <h1 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-neutral-100">新增費用申請</h1>
      {nre.notice && (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-expense-nre-notice>
          {nre.notice}
        </p>
      )}
      {context.boards.length === 0 ? (
        <p className="text-sm text-neutral-500 dark:text-neutral-400">你目前沒有可以申請的專案(看不到任何看板)。</p>
      ) : (
        <ExpenseForm context={context} prefill={nre.prefill} />
      )}
    </div>
  );
}
