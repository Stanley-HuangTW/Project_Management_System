"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { cancelExpenseBudgetRequest, decideExpenseBudgetRequest, type ExpenseBudgetDto } from "@/systems/expense/actions/expenseBudget";
import { actionErrorMessage } from "@/shared/lib/userError";

const approve = "rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-40";
const danger = "rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40";
const plain = "rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800";

/** 預算申請單上的動作:輪到我簽(核准 / 退回)、申請人撤回。 */
export function ExpenseBudgetActions({ request, cancelOnly = false }: { request: ExpenseBudgetDto; /** 列表上只放「撤回」(簽核要點進單的頁面)。 */ cancelOnly?: boolean }) {
  const router = useRouter();
  const { confirm, prompt, notify } = useDialogs();
  const [busy, setBusy] = useState(false);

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

  async function sign(decision: "APPROVED" | "REJECTED") {
    const note = await prompt(
      decision === "APPROVED"
        ? `核准 ${request.numberLabel}(${request.boardName},增減 ${request.total.toLocaleString("zh-TW")} 元)。若這是最後一關,核准後會直接寫進專案的核准預算。要附備註的話寫在這裡,可以留空。`
        : `退回 ${request.numberLabel}(${request.boardName}),請寫下原因(申請人會收到通知)。`,
      {
        title: decision === "APPROVED" ? "核准" : "退回",
        placeholder: decision === "APPROVED" ? "備註(選填)" : "原因",
        required: decision === "REJECTED",
        confirmLabel: decision === "APPROVED" ? "核准" : "退回",
      }
    );
    if (note === null) return;
    await run(() => decideExpenseBudgetRequest(request.id, decision, note), decision === "APPROVED" ? "無法核准" : "無法退回");
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-expense-budget-actions>
      {request.canSign && !cancelOnly && (
        <>
          <button type="button" disabled={busy} onClick={() => void sign("APPROVED")} data-budget-approve className={approve}>
            核准
          </button>
          <button type="button" disabled={busy} onClick={() => void sign("REJECTED")} data-budget-reject className={danger}>
            退回
          </button>
        </>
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
