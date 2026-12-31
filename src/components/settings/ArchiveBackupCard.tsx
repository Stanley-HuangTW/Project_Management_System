"use client";

import { useEffect, useState, useTransition } from "react";
import { Archive, Download, RefreshCw, Trash2 } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";
import { actionErrorMessage } from "@/shared/lib/userError";
import { deleteArchive, listArchiveFiles, restoreBackup, setArchiveSchedule, triggerArchiveNow } from "@/lib/actions/backup";
import {
  ARCHIVE_MAX_EVERY,
  ARCHIVE_UNIT_LABELS,
  dueOccurrence,
  nextOccurrence,
  type ArchiveSchedule,
  type ArchiveUnit,
} from "@/lib/archiveSchedule";
import type { BackupFile } from "@/lib/dbBackup";
import { formatSize, RestoreConfirmModal } from "./BackupSettingsCard";

export type ArchiveCardData = {
  schedule: ArchiveSchedule;
  lastRunDate: string | null;
  lastError: string | null;
  /** 伺服器算好的台北時間,「下一次」用。 */
  now: string;
};

export function ArchiveBackupCard({ data }: { data: ArchiveCardData }) {
  const { notify, confirm } = useDialogs();
  const [schedule, setSchedule] = useState(data.schedule);
  const [isPending, startTransition] = useTransition();
  const [archives, setArchives] = useState<BackupFile[] | null>(null);
  const [running, setRunning] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupFile | null>(null);

  async function refresh() {
    setArchives(await listArchiveFiles());
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await listArchiveFiles();
      if (!cancelled) setArchives(result);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function save(next: ArchiveSchedule) {
    const previous = schedule;
    setSchedule(next);
    startTransition(async () => {
      const result = await setArchiveSchedule(next);
      if (result.error) {
        setSchedule(previous);
        await notify(result.error, { title: "無法儲存" });
      }
    });
  }

  async function handleNow() {
    setRunning(true);
    try {
      const result = await triggerArchiveNow();
      if (result.error) await notify(result.error, { title: "封存失敗" });
      else {
        await notify(`已產生封存備份(${result.timestamp})`, { title: "封存完成" });
        await refresh();
      }
    } finally {
      setRunning(false);
    }
  }

  async function handleDelete(a: BackupFile) {
    const ok = await confirm(
      `確定刪除 ${taipeiDateTime(a.dbCreatedAt)} 的封存備份(${a.timestamp})?資料庫與附件兩個檔案都會刪掉,無法復原。`,
      { title: "刪除封存備份", confirmLabel: "刪除", danger: true }
    );
    if (!ok) return;
    try {
      const result = await deleteArchive(a.timestamp);
      if (result.error) await notify(result.error, { title: "刪除失敗" });
    } catch (err) {
      await notify(actionErrorMessage(err, "刪除失敗"), { title: "刪除失敗" });
    }
    await refresh();
  }

  async function handleRestore(confirmText: string) {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const result = await restoreBackup(restoreTarget.timestamp, confirmText, "archive");
      if (result.error) await notify(result.error, { title: "還原失敗" });
      else {
        await notify(`已還原到「${restoreTarget.timestamp}」(還原前快照:${result.preRestoreTimestamp},在每日備份的清單)`, {
          title: "還原完成",
        });
        setRestoreTarget(null);
      }
    } finally {
      setRestoring(false);
    }
  }

  const fieldClass =
    "rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 px-2 py-1.5 text-sm outline-none focus:border-blue-500 disabled:opacity-50";
  const textClass = "text-sm text-neutral-600 dark:text-neutral-300";
  const due = dueOccurrence(schedule, data.now, data.lastRunDate);
  const next = nextOccurrence(schedule, data.now);

  return (
    <div
      data-archive-card
      className="max-w-2xl rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 py-3"
    >
      <p className="mb-1 flex items-center gap-1.5 text-sm font-medium text-neutral-900 dark:text-neutral-100">
        <Archive size={15} /> 定期封存備份
      </p>
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        跟上面的每日備份分開,另外存在
        <code className="mx-1 rounded bg-neutral-100 dark:bg-neutral-800 px-1">backups-archive/</code>
        資料夾。<strong>系統永遠不會自動刪除</strong>,只有在這裡按刪除才會消失;檔案會一直累積,請留意下面的磁碟空間。
      </p>

      <label className="mb-3 flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-200">
        <input
          type="checkbox"
          disabled={isPending}
          checked={schedule.enabled}
          onChange={(e) =>
            save({ ...schedule, enabled: e.target.checked, startDate: schedule.startDate ?? data.now.slice(0, 10) })
          }
        />
        啟用定期封存
      </label>

      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className={textClass}>每</span>
        <input
          type="number"
          aria-label="間隔"
          min={1}
          max={ARCHIVE_MAX_EVERY}
          key={schedule.every}
          defaultValue={schedule.every}
          disabled={isPending}
          onBlur={(e) => {
            const every = Number(e.target.value);
            if (every !== schedule.every) save({ ...schedule, every });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${fieldClass} w-20 tabular-nums`}
        />
        <select
          aria-label="週期單位"
          value={schedule.unit}
          disabled={isPending}
          onChange={(e) => save({ ...schedule, unit: e.target.value as ArchiveUnit })}
          className={fieldClass}
        >
          {(Object.keys(ARCHIVE_UNIT_LABELS) as ArchiveUnit[]).map((u) => (
            <option key={u} value={u}>
              {ARCHIVE_UNIT_LABELS[u]}
            </option>
          ))}
        </select>
        <span className={textClass}>一次,起算日</span>
        <input
          type="date"
          aria-label="起算日"
          value={schedule.startDate ?? ""}
          disabled={isPending}
          onChange={(e) => e.target.value && save({ ...schedule, startDate: e.target.value })}
          className={fieldClass}
        />
        <select
          aria-label="時"
          value={schedule.hour}
          disabled={isPending}
          onChange={(e) => save({ ...schedule, hour: Number(e.target.value) })}
          className={fieldClass}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")} 點
            </option>
          ))}
        </select>
        <select
          aria-label="分"
          value={schedule.minute}
          disabled={isPending}
          onChange={(e) => save({ ...schedule, minute: Number(e.target.value) })}
          className={fieldClass}
        >
          {[0, 15, 30, 45].map((m) => (
            <option key={m} value={m}>
              {String(m).padStart(2, "0")} 分
            </option>
          ))}
        </select>
      </div>
      {schedule.enabled && (
        <p data-archive-next className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
          {due ? `起算日已經過了,幾分鐘內會做一份;之後下一次:${next}` : `下一次:${next ?? "—"}`}
        </p>
      )}
      {data.lastError && (
        <p className="mb-2 rounded-md bg-red-50 dark:bg-red-950 px-2 py-1.5 text-xs text-red-700 dark:text-red-300">
          上次封存失敗,系統會每幾分鐘再試:{data.lastError}
        </p>
      )}

      <button
        type="button"
        disabled={running}
        onClick={handleNow}
        className="mt-1.5 mb-3 flex items-center gap-1.5 rounded-md border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 text-sm text-neutral-700 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50"
      >
        <RefreshCw size={13} className={running ? "animate-spin" : ""} /> {running ? "封存中..." : "立即封存一份"}
      </button>

      <p className="mb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">封存清單</p>
      {archives === null ? (
        <p className="py-2 text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>
      ) : archives.length === 0 ? (
        <p className="py-2 text-sm text-neutral-400 dark:text-neutral-500">還沒有封存備份。</p>
      ) : (
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-700 rounded-md border border-neutral-200 dark:border-neutral-700">
          {archives.map((a) => (
            <li key={a.timestamp} data-archive-row className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate tabular-nums text-neutral-700 dark:text-neutral-100">
                {taipeiDateTime(a.dbCreatedAt)}
                <span className="ml-2 text-[11px] text-neutral-400 dark:text-neutral-500" title="備份檔的名稱">
                  {a.timestamp}
                </span>
              </span>
              <span className="shrink-0 text-xs text-neutral-400 dark:text-neutral-500">
                DB {formatSize(a.dbSize)}
                {a.uploadsSize !== null && ` · 附件 ${formatSize(a.uploadsSize)}`}
              </span>
              <a
                href={`/api/backups/${a.timestamp}/db?source=archive`}
                title={`下載這一份的資料庫備份(${a.timestamp},.sql.gz)`}
                className="flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950"
              >
                <Download size={12} /> 資料庫
              </a>
              {a.uploadsSize !== null && (
                <a
                  href={`/api/backups/${a.timestamp}/uploads?source=archive`}
                  title={`下載這一份的附件備份(${a.timestamp},.tgz)`}
                  className="flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950"
                >
                  <Download size={12} /> 附件
                </a>
              )}
              <button
                type="button"
                onClick={() => setRestoreTarget(a)}
                className="shrink-0 rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
              >
                還原
              </button>
              <button
                type="button"
                aria-label={`刪除封存 ${a.timestamp}`}
                title="刪除這一份(無法復原)"
                onClick={() => handleDelete(a)}
                className="shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <RestoreConfirmModal
        open={restoreTarget !== null}
        onOpenChange={(open) => !open && setRestoreTarget(null)}
        description={
          restoreTarget
            ? `即將還原到 ${taipeiDateTime(restoreTarget.dbCreatedAt)}(台北時間)的封存備份「${restoreTarget.timestamp}」。`
            : ""
        }
        requiredText={restoreTarget?.timestamp ?? ""}
        busy={restoring}
        onConfirm={() => handleRestore(restoreTarget?.timestamp ?? "")}
      />
    </div>
  );
}
