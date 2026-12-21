"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { FileSpreadsheet, Paperclip } from "lucide-react";
import { parseExpenseExcel, settleExpenseRequest, uploadExpenseAttachment, type ExpenseExcelImport, type ExpenseRequestDto } from "@/systems/expense/actions/expense";
import { signerWithVia, validateSettlement, type SubjectDef } from "@/systems/expense/lib/expense";
import { actionErrorMessage } from "@/shared/lib/userError";
import { ExpenseLinesEditor, draftTotal, fromDraftLines, toDraftLines, type DraftLine } from "@/systems/expense/components/ExpenseLinesEditor";

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 核銷:已核准的申請,申請人填實際發生的金額與日期(預先帶入申請的數字),按下去就記進預算的「實際支出」。 */
export function ExpenseSettleForm({ request, subjects }: { request: ExpenseRequestDto; subjects: SubjectDef[] }) {
  const router = useRouter();
  const { confirm, notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  // 實際明細預先帶入預估的明細(改金額、增減列即可);舊的申請沒有明細就放一列「其他」。
  // 上次核銷超過預估被退回的,實際明細、日期、說明帶回來接著改。
  const redo = request.actualLines.length > 0;
  const [lines, setLines] = useState<DraftLine[]>(
    redo ? toDraftLines(request.actualLines) : request.lines.length > 0 ? toDraftLines(request.lines) : [{ subject: "其他", amount: String(request.amount), note: "" }]
  );
  const [date, setDate] = useState(redo && request.actualDate ? request.actualDate : request.costDate);
  const [note, setNote] = useState(redo ? request.settlementNote : "");
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const excelInput = useRef<HTMLInputElement>(null);
  const [imported, setImported] = useState<{ fileName: string; data: ExpenseExcelImport } | null>(null);
  const actual = draftTotal(lines);
  const diff = Number.isFinite(actual) ? actual - request.amount : 0;

  /** 讀 ERP 報支單 Excel:實際金額、日期預先填好,檔案一併當憑證;不寫任何資料,看過再按核銷。 */
  async function importExcel(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const result = await parseExpenseExcel(request.id, form);
      if (result.error || !result.result) {
        await notify(result.error ?? "讀不到內容", { title: "無法匯入" });
        return;
      }
      const data = result.result;
      setLines(toDraftLines(data.suggestedLines));
      if (data.suggestedDate) setDate(data.suggestedDate);
      // 實際比核准的多時,說明要寫「為什麼多」,不能拿匯入的明細頂替;沒多就直接帶入明細。
      setNote(data.totalTwd > request.amount ? "" : data.suggestedNote);
      setFiles((prev) => (prev.some((f) => f.name === file.name && f.size === file.size) ? prev : [...prev, file]));
      setImported({ fileName: file.name, data });
    } catch (err) {
      await notify(actionErrorMessage(err, "匯入失敗,請稍後再試"), { title: "無法匯入" });
    } finally {
      setBusy(false);
      if (excelInput.current) excelInput.current.value = "";
    }
  }

  async function submit() {
    const invalid = validateSettlement(request.amount, { actualAmount: actual, actualDate: date, note, lines: fromDraftLines(lines) });
    if (invalid) {
      await notify(invalid, { title: "無法核銷" });
      return;
    }
    const ok = await confirm(
      `確定核銷 ${request.numberLabel}「${request.title}」:實際 ${actual.toLocaleString("zh-TW")} 元(核准 ${request.amount.toLocaleString("zh-TW")} 元)。${actual > request.amount ? "實際超過核准的預估,要老闆再次同意後才會記進專案預算。" : "核銷後會記進專案的預算,不能再改。"}`,
      { title: "核銷", confirmLabel: "核銷" }
    );
    if (!ok) return;
    setBusy(true);
    try {
      const result = await settleExpenseRequest(request.id, { actualAmount: actual, actualDate: date, note, lines: fromDraftLines(lines) });
      if (result.error) {
        await notify(result.error, { title: "無法核銷" });
        return;
      }
      if (result.pending) {
        await notify("實際金額超過核准的預估,已送出請老闆再次同意。同意、記進預算後,請到這張申請單的「核銷憑證」上傳憑證(ERP 報支單 Excel 也請一起補上)。", { title: "等再次同意" });
        router.refresh();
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
      {request.settleComment && (
        <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300" data-settle-rejected-notice>
          上次核銷超過預估,被{request.settleDecidedByName ? signerWithVia(request.settleDecidedByName, request.settleViaName) : "老闆"}退回:{request.settleComment}。明細、日期、說明已帶回來,修改後可以重新核銷。
        </p>
      )}
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        申請已核准:預估 {request.amount.toLocaleString("zh-TW")} 元(費用還沒發生,先算進專案預算的「已承諾」)。向公司 ERP 請款、費用實際發生後,依實際明細與日期核銷,就會改記成「已發生」;實際比核准的多,要寫原因,而且要老闆再次同意才會記進預算。
      </p>
      <div className="mb-3">
        <button type="button" disabled={busy} onClick={() => excelInput.current?.click()} data-settle-import className="flex items-center gap-1.5 rounded-md border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40 dark:border-blue-800 dark:bg-neutral-900 dark:text-blue-300 dark:hover:bg-blue-950/40">
          <FileSpreadsheet size={13} /> 從 ERP 報支單 Excel 匯入實際費用
        </button>
        <input ref={excelInput} type="file" accept=".xlsx" className="hidden" data-settle-import-input onChange={(e) => void importExcel(e.target.files?.[0])} />
        {imported && (
          <div className="mt-2 rounded-md border border-neutral-200 bg-white p-2.5 text-xs dark:border-neutral-700 dark:bg-neutral-900" data-settle-imported>
            <p className="font-medium text-neutral-800 dark:text-neutral-100">
              已讀取「{imported.fileName}」:總計 {imported.data.totalTwd.toLocaleString("zh-TW")} 元
              {imported.data.applicant ? `(${imported.data.applicant}` : "("}{imported.data.destination ? ` ${imported.data.destination}` : ""}{imported.data.startDate && imported.data.endDate ? ` ${imported.data.startDate}~${imported.data.endDate}` : ""})
            </p>
            {imported.data.lines.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-neutral-600 dark:text-neutral-300">
                {imported.data.lines.map((l, i) => (
                  <li key={i}>
                    {l.item || "(未填項目)"}{l.description ? `(${l.description})` : ""} {l.amountTwd === null ? "—" : `${l.amountTwd.toLocaleString("zh-TW")} 元`}
                  </li>
                ))}
              </ul>
            )}
            {imported.data.warnings.map((w, i) => (
              <p key={i} className="mt-1 text-amber-700 dark:text-amber-400" data-settle-warning>⚠ {w}</p>
            ))}
            <p className="mt-1 text-neutral-400">明細、日期已填進下面(項目對不上會計科目的歸「其他」),請確認或修改後再按「核銷」;這個檔案也會一併存成憑證。</p>
          </div>
        )}
      </div>
      <div className="mb-3">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">實際費用明細(台幣,元)</span>
        <ExpenseLinesEditor lines={lines} onChange={setLines} subjects={subjects} total={actual} totalLabel="實際合計(已發生)" />
        {diff !== 0 && Number.isFinite(diff) && (
          <span className={`mt-1 block text-[11px] ${diff > 0 ? "text-red-600" : "text-green-700"}`}>
            比預估的{diff > 0 ? "多" : "少"} {Math.abs(diff).toLocaleString("zh-TW")} 元
          </span>
        )}
      </div>
      <label className="block sm:max-w-xs">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">實際發生日期</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} data-settle="date" />
      </label>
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
