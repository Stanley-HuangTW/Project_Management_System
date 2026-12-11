"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { submitExpenseBudgetRequest } from "@/systems/expense/actions/expenseBudget";
import { actionErrorMessage } from "@/shared/lib/userError";

/** 專案預算申請單的送出:說明 + 送出按鈕(內容由伺服器重新讀取,不信畫面上的數字)。 */
export function ExpenseBudgetForm({ boardId, disabled, total }: { boardId: string; disabled: boolean; total: number }) {
  const router = useRouter();
  const { confirm, notify } = useDialogs();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const ok = await confirm(`確定送出專案預算申請嗎?這次帶入核准預算的增減合計 ${total.toLocaleString("zh-TW")} 元,依預設簽核流程簽核,最後一關核准後才會寫進專案的核准預算。`, { title: "送出專案預算申請", confirmLabel: "送出" });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await submitExpenseBudgetRequest(boardId, note);
      if (result.error || !result.id) {
        await notify(result.error ?? "無法送出", { title: "無法送出" });
        return;
      }
      router.push(`/expense/budget/${result.id}`);
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "送出失敗,請稍後再試"), { title: "無法送出" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-expense-budget-form>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">說明(給簽核的人看,選填)</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
          data-field="note"
        />
      </label>
      <button type="button" disabled={busy || disabled} onClick={() => void submit()} data-expense-budget-submit className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        送出申請
      </button>
    </div>
  );
}
