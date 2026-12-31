"use client";

import { Paperclip, X } from "lucide-react";
import { formatFileSize } from "@/shared/lib/bomFiles";
import { checkFeedbackFiles, FEEDBACK_MAX_FILE_SIZE, FEEDBACK_MAX_FILES } from "@/shared/lib/feedback";

/** 回報表單的附件欄:選檔案(可多個)、列出來、可以拿掉;不合規定時直接寫原因。 */
export function FeedbackFilePicker({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled: boolean }) {
  const error = checkFeedbackFiles(files);
  return (
    <div className="mt-1.5 text-xs">
      <label
        className={`inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 ${disabled ? "opacity-50" : "cursor-pointer hover:underline"}`}
        title={`最多 ${FEEDBACK_MAX_FILES} 個,單一檔案 ${formatFileSize(FEEDBACK_MAX_FILE_SIZE)} 以內`}
      >
        <Paperclip size={12} /> 附加檔案(截圖、PDF、Excel…)
        <input
          type="file"
          multiple
          disabled={disabled}
          data-feedback-files
          className="sr-only"
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            // 清掉輸入框,同一個檔案拿掉後還能再選一次。
            e.target.value = "";
            if (picked.length > 0) onChange([...files, ...picked]);
          }}
        />
      </label>
      {files.length > 0 && (
        <ul data-feedback-file-list className="mt-1 space-y-0.5">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
              <span className="min-w-0 truncate">{file.name}</span>
              <span className="shrink-0 text-neutral-400 dark:text-neutral-500">{formatFileSize(file.size)}</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                aria-label={`拿掉 ${file.name}`}
                className="ml-auto shrink-0 text-neutral-400 hover:text-red-600"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-0.5 text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** 選好的檔案包成 FormData 交給 submitFeedback。 */
export function feedbackFilesForm(files: File[]): FormData | undefined {
  if (files.length === 0) return undefined;
  const form = new FormData();
  for (const file of files) form.append("files", file);
  return form;
}
