import Link from "next/link";
import { listExpenseRequests } from "@/systems/expense/actions/expense";
import { ExpenseTable } from "@/systems/expense/components/expenseUi";

/** 我的申請:自己送出的費用申請(A 樣機製作、B 物料設備-測試、C 模具與治具、D 委外與認證、E 出差)與目前的簽核進度。 */
export default async function ExpenseHomePage() {
  const rows = await listExpenseRequests("mine");
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6" data-expense-home>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">我的申請</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">樣機製作、物料設備-測試、模具與治具、委外與認證、出差的費用申請,依「簽核設定」的流程依序簽核(預設 PMD → Project Leader → 研發處主管 → 總經理);核准後依實際花費核銷。</p>
        </div>
        <Link href="/expense/new" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
          新增申請
        </Link>
      </div>
      <ExpenseTable rows={rows} empty="你還沒有申請。按「新增申請」開始。" />
    </div>
  );
}
