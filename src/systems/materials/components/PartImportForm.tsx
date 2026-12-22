"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet } from "lucide-react";
import { actionErrorMessage } from "@/shared/lib/userError";
import { commitPartImport, downloadPartTemplate, previewPartImport, type PartImportPreview } from "@/systems/materials/actions/partImport";

const ACTION_LABELS = { create: "新增", update: "更新", skip: "略過(已存在)" } as const;
const MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function saveBase64(base64: string, fileName: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** 料號 Excel 匯入:選檔 → 預覽(不寫入)→ 確認匯入。確認時伺服器會重新讀一次檔案。 */
export function PartImportForm() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [mode, setMode] = useState<"skip" | "update">("skip");
  const [preview, setPreview] = useState<PartImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function formData(): FormData | null {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("請先選擇 Excel 檔(.xlsx)");
      return null;
    }
    const fd = new FormData();
    fd.set("file", file);
    fd.set("mode", mode);
    return fd;
  }

  async function runPreview() {
    const fd = formData();
    if (!fd) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setPreview(null);
    try {
      setPreview(await previewPartImport(fd));
    } catch (err) {
      setError(actionErrorMessage(err, "讀取檔案失敗"));
    } finally {
      setBusy(false);
    }
  }

  async function runCommit() {
    const fd = formData();
    if (!fd) return;
    setBusy(true);
    setError(null);
    try {
      const r = await commitPartImport(fd);
      setDone(`匯入完成:新增 ${r.created} 筆、更新 ${r.updated} 筆、略過 ${r.skipped} 筆、有錯誤未匯入 ${r.errors} 筆。`);
      setPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      setFileName("");
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "匯入失敗"));
    } finally {
      setBusy(false);
    }
  }

  async function template() {
    try {
      saveBase64(await downloadPartTemplate(), "料號匯入範本.xlsx");
    } catch (err) {
      setError(actionErrorMessage(err, "下載失敗"));
    }
  }

  const importable = preview ? preview.create + preview.update : 0;

  return (
    <div className="space-y-4" data-testid="part-import">
      <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void template()} className="flex items-center gap-1 text-sm text-blue-600 hover:underline" data-testid="part-template">
            <Download size={14} /> 下載匯入範本
          </button>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">表頭欄位順序不拘,只有「料號」「品名」一定要有;廠商請填「廠商」頁已建立的名稱或代號。</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-neutral-300 px-3 py-2 text-sm text-neutral-700 hover:border-blue-500 dark:border-neutral-600 dark:text-neutral-200">
            <FileSpreadsheet size={16} />
            <span>{fileName || "選擇 Excel 檔(.xlsx)"}</span>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              data-testid="part-file"
              onChange={(e) => {
                setFileName(e.target.files?.[0]?.name ?? "");
                setPreview(null);
                setDone(null);
                setError(null);
              }}
            />
          </label>
          <fieldset className="flex items-center gap-4 text-sm text-neutral-700 dark:text-neutral-200">
            <legend className="sr-only">料號已經存在時</legend>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">系統已有的料號:</span>
            <label className="flex items-center gap-1">
              <input type="radio" name="mode" checked={mode === "skip"} onChange={() => { setMode("skip"); setPreview(null); }} /> 略過
            </label>
            <label className="flex items-center gap-1" title="以檔案為準更新;檔案裡空白的格子不會蓋掉原本的值">
              <input type="radio" name="mode" checked={mode === "update"} onChange={() => { setMode("update"); setPreview(null); }} /> 更新(空白格不覆蓋)
            </label>
          </fieldset>
          <button type="button" onClick={() => void runPreview()} disabled={busy || !fileName} data-testid="part-preview" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
            {busy && !preview ? "讀取中…" : "預覽"}
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600" data-testid="part-import-error">{error}</p>}
      {done && (
        <p className="text-sm text-emerald-700 dark:text-emerald-400" data-testid="part-import-done">
          {done} <Link href="/materials/parts" className="underline">回料號清單</Link>
        </p>
      )}

      {preview && (
        <div className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-testid="part-import-preview">
          <div className="text-sm text-neutral-800 dark:text-neutral-100">
            <span className="font-medium">{preview.fileName}</span>:共 {preview.total} 列有資料 →
            <span className="ml-2 text-emerald-700 dark:text-emerald-400">新增 {preview.create}</span>
            <span className="ml-2 text-blue-700 dark:text-blue-400">更新 {preview.update}</span>
            <span className="ml-2 text-neutral-500">略過 {preview.skip}</span>
            <span className={`ml-2 ${preview.error ? "text-red-600" : "text-neutral-500"}`}>錯誤 {preview.error}</span>
          </div>
          {preview.ignoredColumns.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">這些欄位認不得,已忽略:{preview.ignoredColumns.join("、")}</p>}

          {preview.samples.length > 0 && (
            <table className="w-full max-w-2xl text-left text-xs">
              <thead className="text-neutral-500 dark:text-neutral-400">
                <tr>
                  <th className="py-1 pr-3 font-medium">列</th>
                  <th className="py-1 pr-3 font-medium">料號</th>
                  <th className="py-1 pr-3 font-medium">品名</th>
                  <th className="py-1 font-medium">動作</th>
                </tr>
              </thead>
              <tbody>
                {preview.samples.map((s) => (
                  <tr key={`${s.action}-${s.rowNo}`} className="border-t border-neutral-100 dark:border-neutral-800">
                    <td className="py-1 pr-3">{s.rowNo}</td>
                    <td className="py-1 pr-3">{s.partNo}</td>
                    <td className="py-1 pr-3">{s.name}</td>
                    <td className="py-1">{ACTION_LABELS[s.action]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {preview.errors.length > 0 && (
            <div>
              <div className="mb-1 flex items-center gap-3 text-sm font-medium text-red-600">
                有問題的列(不會匯入)
                {preview.errorReportBase64 && (
                  <button type="button" onClick={() => saveBase64(preview.errorReportBase64!, "料號匯入錯誤明細.xlsx")} className="flex items-center gap-1 text-xs font-normal text-blue-600 hover:underline" data-testid="part-error-report">
                    <Download size={12} /> 下載錯誤明細
                  </button>
                )}
              </div>
              <ul className="max-h-60 space-y-0.5 overflow-y-auto text-xs text-neutral-700 dark:text-neutral-300" data-testid="part-import-errors">
                {preview.errors.map((e) => (
                  <li key={`${e.rowNo}-${e.message}`}>
                    第 {e.rowNo} 列{e.partNo ? `(${e.partNo})` : ""}:{e.message}
                  </li>
                ))}
              </ul>
              {preview.error > preview.errors.length && <p className="mt-1 text-xs text-neutral-500">只列出前 {preview.errors.length} 筆,完整清單請下載錯誤明細。</p>}
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button type="button" onClick={() => void runCommit()} disabled={busy || importable === 0} data-testid="part-commit" className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              {busy ? "匯入中…" : `確認匯入(新增 ${preview.create}、更新 ${preview.update})`}
            </button>
            {preview.error > 0 && <span className="text-xs text-neutral-500">有錯誤的 {preview.error} 列不會寫入,其餘照匯。</span>}
          </div>
        </div>
      )}
    </div>
  );
}
