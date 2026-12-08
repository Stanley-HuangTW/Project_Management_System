import Link from "next/link";
import { redirect } from "next/navigation";
import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { listExpenseRequests } from "@/systems/expense/actions/expense";
import { ExpenseTable } from "@/systems/expense/components/expenseUi";

/** 全部申請(管理者):所有人的申請與簽核進度。 */
export default async function AllExpensePage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  const session = await requireExpenseSession();
  if (session.role !== "ADMIN") redirect("/expense");
  const { board } = await searchParams;
  const all = await listExpenseRequests("all");
  const rows = board ? all.filter((r) => r.boardId === board) : all;
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">全部申請</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
        所有人送出的費用申請(最近 500 筆)。{board && rows[0] ? `目前只看「${rows[0].boardName}」。` : ""}
        {board && (
          <Link href="/expense/all" className="ml-2 text-blue-700 hover:underline dark:text-blue-400">
            看全部
          </Link>
        )}
      </p>
      <ExpenseTable rows={rows} showApplicant empty="還沒有任何申請。" />
    </div>
  );
}
