import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

export function Field({ label, required, children, className = "" }: { label: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`block text-xs font-medium text-neutral-600 dark:text-neutral-300 ${className}`}>
      <span className="mb-1 block">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">啟用</span>
  ) : (
    <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">停用</span>
  );
}

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  QUOTING: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  ORDERED: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  PARTIAL: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  RECEIVED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  ON_HOLD: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  RETURNED: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  CANCELED: "bg-neutral-100 text-neutral-400 line-through dark:bg-neutral-800 dark:text-neutral-500",
  DRAFT: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
  SUBMITTED: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  IN_PROGRESS: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  DONE: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
};

/** 明細 / 申請單狀態的小標籤(label 由呼叫端用 LINE_STATUS_LABELS / REQUEST_STATUS_LABELS 查好傳進來)。 */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_STYLES[status] ?? STATUS_STYLES.PENDING}`}>{label}</span>;
}
