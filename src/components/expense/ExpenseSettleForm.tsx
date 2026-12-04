"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/components/ui/DialogProvider";
import { Paperclip } from "lucide-react";
import { settleExpenseRequest, uploadExpenseAttachment, type ExpenseRequestDto } from "@/lib/actions/expense";
import { validateSettlement } from "@/lib/expense";
import { actionErrorMessage } from "@/lib/userError";

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 核銷:已核准的申請,申請人填實際發生的金額與日期(預先帶入申請的數字),按下去就記進預算的「實際支出」。 */
export function ExpenseSettleForm({ request }: { request: ExpenseRequestDto }) {
  const router = useRouter();
  const { confirm, notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(String(request.amount));
  const [date, setDate] = useState(request.costDate);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const actual = Number(amount);
  const diff = Number.isFinite(actual) ? actual - request.amount : 0;

  async function submit() {
    const invalid = validateSettlement(request.amount, { actualAmount: actual, actualDate: date, note });
    if (invalid) {
      await notify(invalid, { title: "無法核銷" });
      return;
    }
    const ok = await confirm(
      `確定核銷 ${request.numberLabel}「${request.title}」:實際 ${actual.toLocaleString("zh-TW")} 元(核准 ${request.amount.toLocaleString("zh-TW")} 元)。核銷後會記進專案的預算,不能再改。`,
      { title: "核銷", confirmLabel: "核銷" }
    );
    if (!ok) return;
    setBusy(true);
    try {
      const result = await settleExpenseRequest(request.id, { actualAmount: actual, actualDate: date, note });
      if (result.error) {
        await notify(result.error, { title: "無法核銷" });
        return;
      }
      // 核銷已經成立;憑證一個一個傳,沒傳成功的可以在申請單頁補上傳。
      const failed: string[] = [];
      for (const file of files) {
        const form = new FormData();
        form.set("file", file);
        const uploaded = await uploadExpenseAttachment(request.id, form).catch((err) => ({ error: actionErrorMessage(err, "上傳失敗") }));
        if (uploaded.error) failed.push(uploaded.error);
      }
      if (failed.length > 0) {
        await notify(`核銷已完成,但有憑證沒傳成功:\n${failed.join("\n")}\n\n可以在這張申請單的「核銷憑證」補上傳。`, { title: "核銷完成" });
      }
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "核銷失敗,請稍後再試"), { title: "無法核銷" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20" data-expense-settle>
      <h2 className="mb-1 text-sm font-semibold text-neutral-800 dark:text-neutral-100">核銷實際費用</h2>
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        申請已核准({request.amount.toLocaleString("zh-TW")} 元已先算進專案預算的「已承諾」)。事後花完,填實際金額與日期核銷;實際比核准的多,要寫原因。
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">實際金額(台幣,元)</span>
          <input type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} data-settle="amount" />
          {diff !== 0 && Number.isFinite(diff) && (
            <span className={`mt-1 block text-[11px] ${diff > 0 ? "text-red-600" : "text-green-700"}`}>
              比核准的{diff > 0 ? "多" : "少"} {Math.abs(diff).toLocaleString("zh-TW")} 元
            </span>
          )}
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">實際發生日期</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} data-settle="date" />
        </label>
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">說明{diff > 0 ? "(必填:實際比核准的多)" : "(選填)"}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputClass} data-settle="note" />
      </label>
      <div className="mt-3">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">憑證(發票、收據、行程單…,選填)</span>
        <button type="button" onClick={() => fileInput.current?.click()} data-settle-add-files className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
          <Paperclip size={12} /> 選擇檔案
        </button>
        <input ref={fileInput} type="file" multiple className="hidden" data-settle-files onChange={(e) => { const picked = Array.from(e.target.files ?? []); setFiles((prev) => [...prev, ...picked]); e.target.value = ""; }} />
        {files.length > 0 && (
          <ul className="mt-1 space-y-0.5" data-settle-file-list>
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                <span className="min-w-0 truncate">{f.name}</span>
                <button type="button" aria-label={`移除「${f.name}」`} onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-neutral-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" disabled={busy} onClick={() => void submit()} data-expense-settle-submit className="mt-3 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        核銷
      </button>
    </section>
  );
}
