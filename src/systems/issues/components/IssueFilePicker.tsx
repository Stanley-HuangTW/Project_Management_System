"use client";

import { useEffect, useMemo, useRef } from "react";
import { Camera, FileText, Paperclip, X } from "lucide-react";
import { formatFileSize } from "@/shared/lib/bomFiles";
import { acceptPickedFiles } from "@/systems/issues/lib/issueFilePick";

/**
 * 新增案件時挑附件:「拍照」在手機上直接開相機(電腦上就是選檔案)、「加附件 / 相簿」選照片或任何檔案。
 * 照片會顯示縮圖,方便確認拍到了。檔案在案件送出後才上傳(見 uploadFilesToCase)。
 */
export function IssueFilePicker({
  files,
  onChange,
  disabled,
  big,
}: {
  files: File[];
  onChange: (files: File[], problems: string[]) => void;
  disabled?: boolean;
  /** 手機快速版:按鈕做大、好按。 */
  big?: boolean;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const anyRef = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  const pick = (list: FileList | null) => {
    const out = acceptPickedFiles(files, list);
    onChange(out.files, out.problems);
  };
  const btn = big
    ? "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-neutral-300 px-4 py-3 text-base font-medium text-neutral-800 active:bg-neutral-100 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-100 dark:active:bg-neutral-800"
    : "flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800";

  return (
    <div data-testid="new-attachments">
      {/* 相機只能一次拍一張(capture 不支援多選);相簿 / 檔案可以一次選好幾個。 */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        data-testid="new-attachment-camera"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={anyRef}
        type="file"
        multiple
        className="hidden"
        data-testid="new-attachment-file"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      {files.length > 0 && (
        <ul className={`mb-2 grid gap-2 ${big ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-md border border-neutral-200 p-1.5 text-sm text-neutral-700 dark:border-neutral-700 dark:text-neutral-200" data-testid="new-attachment-item">
              {previews[i] ? (
                // eslint-disable-next-line @next/next/no-img-element -- 本機選的檔案預覽(blob 網址),不走 next/image
                <img src={previews[i]!} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-neutral-100 text-neutral-400 dark:bg-neutral-800">
                  <FileText size={18} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{f.name}</span>
                <span className="block text-xs text-neutral-400">{formatFileSize(f.size)}</span>
              </span>
              <button type="button" onClick={() => onChange(files.filter((_, k) => k !== i), [])} title="移除" aria-label={`移除 ${f.name}`} className="shrink-0 rounded p-2 text-neutral-400 hover:text-red-600">
                <X size={big ? 18 : 14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => cameraRef.current?.click()} disabled={disabled} className={btn} data-testid="new-attachment-camera-btn">
          <Camera size={big ? 20 : 14} /> 拍照
        </button>
        <button type="button" onClick={() => anyRef.current?.click()} disabled={disabled} className={btn}>
          <Paperclip size={big ? 20 : 14} /> {big ? "相簿 / 檔案" : "加附件"}
        </button>
      </div>
    </div>
  );
}
