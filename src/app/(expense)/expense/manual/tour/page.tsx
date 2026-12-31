import Link from "next/link";
import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { ManualTourFrame } from "@/components/manual/ManualTourFrame";

/** 費用申請系統的使用導覽動畫(docs/expense-tour.html)。 */
export default async function ExpenseManualTourPage() {
  await requireExpenseSession();

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6" data-manual-tour>
      <Link href="/expense/manual" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
        ← 回使用手冊
      </Link>
      <h1 className="mt-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">使用導覽</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        跟著畫面走一遍:預算申請、費用申請、簽核、核銷、ERP 匯入、專案花費、追加預算與簽核設定。畫面是示範資料,人名與專案都是虛構的。可以暫停、上一步、下一步,或直接跳到某一章。
      </p>
      <ManualTourFrame kind="expense" />
    </div>
  );
}
