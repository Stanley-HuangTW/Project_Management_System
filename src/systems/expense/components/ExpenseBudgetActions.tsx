"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { cancelExpenseBudgetRequest, decideExpenseBudgetRequest, type ExpenseBudgetDto } from "@/systems/expense/actions/expenseBudget";
import { actionErrorMessage } from "@/shared/lib/userError";

const approve = "rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-40";
const danger = "rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40";
const plain = "rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800";

const primaryLink = "rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700";

/** 預算申請單上的動作:輪到我簽(核准 / 退回前一關 / 退回申請人)、被退回的修改重送、撤回。 */
export function ExpenseBudgetActions({ request, cancelOnly = false }: { request: ExpenseBudgetDto; /** 列表上只放「撤回」(簽核要點進單的頁面)。 */ cancelOnly?: boolean }) {
  const router = useRouter();
  const { confirm, prompt, notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const who = `${request.numberLabel}(${request.boardName}`;

  async function run(work: () => Promise<{ error?: string }>, failTitle: string) {
    setBusy(true);
    try {
      const result = await work();
      if (result.error) {
        await notify(result.error, { title: failTitle });
        return;
      }
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "操作失敗,請稍後再試"), { title: failTitle });
    } finally {
      setBusy(false);
    }
  }

  async function approveIt() {
    const note = await prompt(`核准 ${who},增減 ${request.total.toLocaleString("zh-TW")} 元)。若這是最後一關,核准後會直接寫進專案的核准預算。要附備註的話寫在這裡,可以留空。`, { title: "核准", placeholder: "備註(選填)", confirmLabel: "核准" });
    if (note === null) return;
    await run(() => decideExpenseBudgetRequest(request.id, "APPROVED", note), "無法核准");
  }

  async function sendBack(to: "PREVIOUS" | "APPLICANT") {
    const title = to === "PREVIOUS" ? "退回前一關" : "退回申請人";
    const hint = to === "PREVIOUS" ? "前一關的簽核人會收到通知,看過你的原因後重新簽。" : "申請人會收到通知,修改後重新送出,從第一關重簽。";
    const note = await prompt(`${title}:${who})。${hint}請寫下原因。`, { title, placeholder: "原因", required: true, confirmLabel: "退回" });
    if (note === null) return;
    await run(() => decideExpenseBudgetRequest(request.id, "REJECTED", note, to), "無法退回");
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-expense-budget-actions>
      {request.canSign && !cancelOnly && (
        <>
          <button type="button" disabled={busy} onClick={() => void approveIt()} data-budget-approve className={approve}>
            核准
          </button>
          {request.canReturnPrevious && (
            <button type="button" disabled={busy} onClick={() => void sendBack("PREVIOUS")} data-budget-back className={danger}>
              退回前一關
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void sendBack("APPLICANT")} data-budget-reject className={danger}>
            退回申請人
          </button>
        </>
      )}
      {request.canEdit && !cancelOnly && (
        <Link href={`/expense/budget/new?boardId=${request.boardId}&requestId=${request.id}`} data-budget-edit className={primaryLink}>
          修改後重新送出
        </Link>
      )}
      {request.canCancel && (
        <button
          type="button"
          disabled={busy}
          data-budget-cancel
          className={plain}
          onClick={async () => {
            const ok = await confirm(`確定撤回 ${request.numberLabel} 嗎?撤回後簽核就停止,不會動到預算;要再申請請重新送出。`, { title: "撤回預算申請", confirmLabel: "撤回", danger: true });
            if (ok) await run(() => cancelExpenseBudgetRequest(request.id), "無法撤回");
          }}
        >
          撤回申請
        </button>
      )}
    </div>
  );
}
