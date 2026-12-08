import { getExpenseFormContext } from "@/systems/expense/actions/expense";
import { ExpenseForm } from "@/systems/expense/components/ExpenseForm";

export default async function NewExpensePage() {
  const context = await getExpenseFormContext();
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <h1 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-neutral-100">新增費用申請</h1>
      {context.boards.length === 0 ? (
        <p className="text-sm text-neutral-500 dark:text-neutral-400">你目前沒有可以申請的專案(看不到任何看板)。</p>
      ) : (
        <ExpenseForm context={context} />
      )}
    </div>
  );
}
