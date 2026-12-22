"use client";

import { useState } from "react";
import { Paperclip, Upload, X } from "lucide-react";
import { UserSelect } from "@/components/ui/UserSelect";
import type { UserOption } from "@/shared/types/board";
import { setCriterionDueDate, setCriterionOwner, type GateCriterionRow } from "@/lib/actions/gate";
import { deleteCriterionFile, uploadCriterionFile } from "@/lib/actions/gateAttachment";
import { describeDeadline, taipeiClock } from "@/lib/todoDeadline";
import { formatFileSize } from "@/shared/lib/bomFiles";
import { withWeekday } from "@/shared/lib/weekdayLabel";

const TONE: Record<string, string> = {
  overdue: "text-red-600 dark:text-red-400",
  today: "text-amber-600 dark:text-amber-400",
  soon: "text-amber-600 dark:text-amber-400",
  later: "text-neutral-500 dark:text-neutral-400",
};

/** 一條出口條件的負責人、期限與附件(給審核者查閱的文件)。canEdit:能改負責人與期限(閘門設定權限、而且還沒放行)。 */
export function CriterionTracking({
  criterion,
  staff,
  canEdit,
  busy,
  run,
  confirm,
}: {
  criterion: GateCriterionRow;
  staff: UserOption[];
  canEdit: boolean;
  busy: boolean;
  run: (work: () => Promise<{ error?: string }>, failTitle: string) => Promise<boolean>;
  confirm: (message: string, options?: Record<string, unknown>) => Promise<boolean>;
}) {
  const [today] = useState(() => taipeiClock(new Date()).date);
  const [uploading, setUploading] = useState(false);
  const due = criterion.dueDate;
  const tone = due && !criterion.met ? describeDeadline(today, due) : null;

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    await run(() => uploadCriterionFile(criterion.id, form), "無法上傳");
    setUploading(false);
  }

  if (!canEdit && !criterion.ownerId && !due && criterion.attachments.length === 0 && !criterion.canUpload) return null;

  return (
    <div className="ml-6 flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" data-criterion-tracking={criterion.id}>
      <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
        負責人
        {canEdit ? (
          <UserSelect
            users={staff}
            value={criterion.ownerId ?? ""}
            disabled={busy}
            emptyLabel="未指定"
            onChange={(userId) => void run(() => setCriterionOwner(criterion.id, userId || null), "無法指定負責人")}
            className="w-40 rounded-md border border-neutral-300 px-2 py-0.5 text-[11px] dark:border-neutral-600 dark:bg-neutral-900"
          />
        ) : (
          <span className="text-neutral-700 dark:text-neutral-200">{criterion.ownerName ?? "未指定"}</span>
        )}
      </span>
      <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
        期限
        {canEdit ? (
          <input
            type="date"
            value={due ?? ""}
            disabled={busy}
            aria-label={`「${criterion.text}」的期限`}
            title="到期前一天、當天、逾期會提醒負責人"
            onChange={(e) => void run(() => setCriterionDueDate(criterion.id, e.target.value || null), "無法設定期限")}
            className="rounded-md border border-neutral-300 px-1 py-0.5 text-[11px] dark:border-neutral-600 dark:bg-neutral-900"
          />
        ) : (
          <span className="text-neutral-700 dark:text-neutral-200">{due ? withWeekday(due) : "未設定"}</span>
        )}
        {tone && <span data-criterion-due-tone={tone.tone} className={TONE[tone.tone]}>{tone.text}</span>}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
        文件
        {criterion.attachments.map((a) => (
          <span key={a.id} data-criterion-file={a.id} className="flex items-center gap-0.5 rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">
            <Paperclip size={10} className="shrink-0" />
            <a href={`/api/gate-attachments/${a.id}`} target="_blank" rel="noreferrer" className="max-w-56 truncate text-blue-600 hover:underline dark:text-blue-400" title={`${a.fileName}(${formatFileSize(a.size)})`}>
              {a.fileName}
            </a>
            {a.canDelete && (
              <button
                type="button"
                disabled={busy}
                aria-label={`刪除 ${a.fileName}`}
                onClick={async () => {
                  if (await confirm(`刪除文件「${a.fileName}」?`, { title: "刪除文件", confirmLabel: "刪除", danger: true })) {
                    await run(() => deleteCriterionFile(a.id), "無法刪除");
                  }
                }}
                className="text-neutral-400 hover:text-red-600"
              >
                <X size={10} />
              </button>
            )}
          </span>
        ))}
        {criterion.attachments.length === 0 && !criterion.canUpload && <span>—</span>}
        {criterion.canUpload && (
          <label className="flex cursor-pointer items-center gap-0.5 rounded-md border border-dashed border-neutral-300 px-1.5 py-0.5 hover:border-blue-400 hover:text-blue-600 dark:border-neutral-600">
            <Upload size={10} /> {uploading ? "上傳中…" : "上傳"}
            <input
              type="file"
              className="hidden"
              disabled={busy || uploading}
              data-criterion-upload={criterion.id}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void upload(file);
              }}
            />
          </label>
        )}
      </span>
    </div>
  );
}
