import Link from "next/link";
import { getExpenseBudgetDraft, getExpenseBudgetRequest, listBudgetRequestableBoards } from "@/systems/expense/actions/expenseBudget";
import { BudgetLinesTable } from "@/systems/expense/components/ExpenseBudgetView";
import { ExpenseBudgetForm } from "@/systems/expense/components/ExpenseBudgetForm";
import { SignHistory } from "@/systems/expense/components/expenseUi";
import { resubmitFields } from "@/systems/expense/lib/expenseBudget";

/**
 * 新增專案預算申請:?boardId=… 是專案管理系統 NRE 報價單「整案申請」帶來的。伺服器端重新讀這個專案的報價與估算,
 * 跟已核准的預算比,列出這次要申請的各列;沒帶 boardId 就先選專案(自己擔任 PMD / Project Leader 的)。
 * addPhase / addCategory / addAmount 是超支的地方「申請追加預算」帶來的,只是預先填好,送出時伺服器端照樣檢查。
 * requestId = 修改被退回的那一張(只有申請人),帶回上次填的內容。
 */
export default async function NewExpenseBudgetPage({ searchParams }: { searchParams: Promise<{ boardId?: string; addPhase?: string; addCategory?: string; addAmount?: string; requestId?: string }> }) {
  const { boardId, addPhase, addCategory, addAmount, requestId } = await searchParams;
  const prefill = addCategory ? { phaseId: addPhase ?? "", category: addCategory, amount: addAmount ?? "" } : undefined;
  if (!boardId) {
    const boards = await listBudgetRequestableBoards();
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">新增預算申請</h1>
        <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">選專案。只有專案的 PMD / Project Leader(管理者看得到全部)可以提專案預算申請。</p>
        {boards.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">你目前沒有擔任 PMD / Project Leader 的專案。</p>
        ) : (
          <ul className="space-y-1.5" data-budget-board-list>
            {boards.map((b) => (
              <li key={b.id}>
                <Link href={`/expense/budget/new?boardId=${b.id}`} className="block rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-800 hover:border-blue-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100">
                  {b.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const [{ draft, error }, found] = await Promise.all([getExpenseBudgetDraft(boardId), requestId ? getExpenseBudgetRequest(requestId) : null]);
  const old = found && found.canEdit && found.boardId === boardId ? found : null;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6" data-expense-budget-new>
      <div>
        <Link href="/expense/budget" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
          ← 回預算申請
        </Link>
        <h1 className="mt-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {old ? `修改 ${old.numberLabel}` : "新增預算申請"}
          {draft ? `:${draft.boardName}` : ""}
        </h1>
      </div>
      {old && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900 dark:bg-amber-950/30">
          <SignHistory history={old.history} />
        </div>
      )}
      {requestId && !old ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-budget-error>
          這一張不能修改(只有申請人能改自己被退回的預算申請)。
        </p>
      ) : error || !draft ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-budget-error>
          {error ?? "讀不到這個專案的預算內容"}
        </p>
      ) : (
        <>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            下面是跟目前已核准的預算比、這次要申請的內容(NRE 報價單、人力表的人力估算、樣機 BOM 的材料估算);金額由系統讀取,不能在這裡改,要改請回專案管理系統調整後再申請。簽核順序:{draft.flow.join(" → ") || "不需要簽核"}。最後一關核准後,才會寫進專案的核准預算。
          </p>
          {draft.lines.length === 0 ? (
            <p className="rounded-md border border-dashed border-neutral-200 py-10 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">NRE 報價、人力表與 BOM 的估算目前沒有需要申請的內容(都已經核准了);下面還是可以追加預算,或手動設定各階段的出差費用與物料設備-測試預算。</p>
          ) : (
            <BudgetLinesTable lines={draft.lines} />
          )}
          {draft.skipped.length > 0 && (
            <ul className="rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" data-budget-skipped>
              {draft.skipped.map((s, i) => (
                <li key={i}>
                  不列入「{s.description}」:{s.reason}
                </li>
              ))}
            </ul>
          )}
          {draft.problems.length > 0 && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300" data-budget-problems>
              {draft.problems.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          )}
          <ExpenseBudgetForm
            boardId={draft.boardId}
            disabled={draft.problems.length > 0}
            total={draft.total}
            cells={draft.manualCells}
            lines={draft.lines}
            approvedCells={draft.cells}
            prefill={prefill}
            resubmit={old ? { id: old.id, numberLabel: old.numberLabel, note: old.note, fields: resubmitFields(old.lines) } : undefined}
          />
        </>
      )}
    </div>
  );
}
