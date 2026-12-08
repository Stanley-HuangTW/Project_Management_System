"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Paperclip, X } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { deleteExpenseAttachment, uploadExpenseAttachment, type ExpenseRequestDto } from "@/systems/expense/actions/expense";
import { actionErrorMessage } from "@/shared/lib/userError";

const sizeLabel = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** 核銷的憑證(發票、收據、行程單…):已核銷的申請列出檔案、可以下載;申請人(或管理者)可以補上傳或刪除。 */
export function ExpenseReceipts({ request }: { request: ExpenseRequestDto }) {
  const router = useRouter();
  const { confirm, notify } = useDialogs();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    const failed: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set("file", file);
        const result = await uploadExpenseAttachment(request.id, form).catch((err) => ({ error: actionErrorMessage(err, "上傳失敗") }));
        if (result.error) failed.push(result.error);
      }
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
    if (failed.length > 0) await notify(failed.join("\n"), { title: "有檔案沒傳成功" });
    router.refresh();
  }

  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-expense-receipts>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">核銷憑證</h2>
        {request.canAttach && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => input.current?.click()}
              data-receipt-add
              className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Paperclip size={12} /> 上傳憑證
            </button>
            <input ref={input} type="file" multiple className="hidden" data-receipt-input onChange={(e) => void upload(e.target.files)} />
          </>
        )}
      </div>
      {request.attachments.length === 0 ? (
        <p className="text-sm text-neutral-400">{request.canAttach ? "還沒有憑證,可以按「上傳憑證」補上。" : "沒有憑證。"}</p>
      ) : (
        <ul className="space-y-1">
          {request.attachments.map((a) => (
            <li key={a.id} data-receipt={a.id} className="flex items-center gap-2 text-sm">
              <FileText size={14} className="shrink-0 text-neutral-400" />
              <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer" className="min-w-0 truncate text-blue-700 hover:underline dark:text-blue-400" title={a.fileName}>
                {a.fileName}
              </a>
              <span className="shrink-0 text-xs text-neutral-400">{sizeLabel(a.size)}</span>
              {request.canAttach && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`刪除「${a.fileName}」`}
                  data-receipt-delete
                  className="ml-auto shrink-0 text-neutral-400 hover:text-red-600 disabled:opacity-40"
                  onClick={async () => {
                    const ok = await confirm(`確定刪除憑證「${a.fileName}」嗎?`, { title: "刪除憑證", confirmLabel: "刪除", danger: true });
                    if (!ok) return;
                    setBusy(true);
                    try {
                      const result = await deleteExpenseAttachment(a.id);
                      if (result.error) await notify(result.error, { title: "無法刪除" });
                      router.refresh();
                    } catch (err) {
                      await notify(actionErrorMessage(err, "刪除失敗"), { title: "無法刪除" });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
