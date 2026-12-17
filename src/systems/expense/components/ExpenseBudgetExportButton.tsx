"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { exportExpenseBudgetRequest } from "@/systems/expense/actions/expenseBudget";
import { actionErrorMessage } from "@/shared/lib/userError";

/** 預算申請單的「匯出 Excel」:橫向 A4 一頁寬,印出來請主管紙筆簽核(簽名、日期欄留白)。 */
export function ExpenseBudgetExportButton({ id }: { id: string }) {
  const { notify } = useDialogs();
  const [busy, setBusy] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const out = await exportExpenseBudgetRequest(id);
      if ("error" in out) {
        await notify(out.error, { title: "無法匯出" });
        return;
      }
      const bytes = Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      await notify(actionErrorMessage(err, "匯出失敗"), { title: "無法匯出" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      data-expense-budget-export
      title="匯出成 Excel(橫向 A4 一頁寬,含簽核欄),印出來請主管紙筆簽核"
      className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
    >
      <Download size={14} /> {busy ? "匯出中…" : "匯出 Excel"}
    </button>
  );
}
