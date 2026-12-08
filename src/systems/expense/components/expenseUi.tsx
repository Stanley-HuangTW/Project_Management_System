import Link from "next/link";
import { Check, Circle, Clock, Pencil, X } from "lucide-react";
import { EXPENSE_STATUS_LABELS, type ExpenseRequestStatus } from "@/systems/expense/lib/expense";
import type { ExpenseRequestDto } from "@/systems/expense/actions/expense";

export const money = (n: number) => `${n.toLocaleString("zh-TW")} 元`;

const STATUS_CLASS: Record<ExpenseRequestStatus, string> = {
  DRAFT: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
  PENDING: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  APPROVED: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  REJECTED: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  CANCELED: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400",
  SETTLING: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  SETTLED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
};

export function StatusBadge({ status }: { status: ExpenseRequestStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>{EXPENSE_STATUS_LABELS[status]}</span>;
}

/** 申請單列表(我的申請、全部申請、待我簽核共用)。 */
export function ExpenseTable({ rows, showApplicant = false, empty }: { rows: ExpenseRequestDto[]; showApplicant?: boolean; empty: string }) {
  if (rows.length === 0) {
    return <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      <table className="w-full min-w-[940px] text-sm" data-expense-table>
        <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
          <tr>
            <th className="px-3 py-2 text-left font-medium">單號</th>
            <th className="px-3 py-2 text-left font-medium">類型</th>
            <th className="px-3 py-2 text-left font-medium">名稱</th>
            <th className="px-3 py-2 text-left font-medium">專案 / 階段</th>
            {showApplicant && <th className="px-3 py-2 text-left font-medium">申請人</th>}
            <th className="px-3 py-2 text-right font-medium">金額</th>
            <th className="px-3 py-2 text-right font-medium">實際</th>
            <th className="px-3 py-2 text-left font-medium">狀態</th>
            <th className="px-3 py-2 text-left font-medium">簽核進度</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
          {rows.map((r) => (
            <tr key={r.id} data-expense-row={r.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800">
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">
                <Link href={`/expense/${r.id}`} className="hover:text-blue-600">
                  {r.numberLabel}
                </Link>
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">{r.typeLabel}</td>
              <td className="max-w-[260px] truncate px-3 py-2 text-neutral-900 dark:text-neutral-100">
                <Link href={`/expense/${r.id}`} className="hover:text-blue-600" title={r.title}>
                  {r.title}
                </Link>
              </td>
              <td className="max-w-[220px] truncate px-3 py-2 text-neutral-600 dark:text-neutral-300">
                {r.boardName}
                {r.groupName && <span className="text-neutral-400 dark:text-neutral-500"> / {r.groupName}</span>}
              </td>
              {showApplicant && <td className="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">{r.applicantName ?? "—"}</td>}
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-900 dark:text-neutral-100">{money(r.amount)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-600 dark:text-neutral-300">{r.actualAmount === null ? "—" : money(r.actualAmount)}</td>
              <td className="px-3 py-2">
                {r.canEdit ? (
                  // 草稿 / 被退回的申請(自己的):點狀態直接進到修改畫面。
                  <Link href={`/expense/${r.id}?edit=1`} title="點一下修改這張申請" data-expense-status-edit className="inline-flex items-center gap-1 rounded hover:ring-2 hover:ring-blue-400">
                    <StatusBadge status={r.status} />
                    <Pencil size={11} className="text-blue-600 dark:text-blue-400" aria-hidden />
                  </Link>
                ) : (
                  <StatusBadge status={r.status} />
                )}
              </td>
              <td className="px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400">{r.progress || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 簽核紀錄:依序每一關,誰簽了、什麼時候、說了什麼;還沒簽的標出輪到誰。 */
export function ExpenseSteps({ request }: { request: ExpenseRequestDto }) {
  if (request.steps.length === 0) {
    return <p className="text-sm text-neutral-400">{request.status === "APPROVED" ? "這張申請不需要簽核(每一關都略過了)。" : "還沒送審。"}</p>;
  }
  const currentOrder = request.status === "PENDING" ? request.steps.find((s) => s.decision === null)?.order : undefined;
  return (
    <ol className="space-y-2" data-expense-steps>
      {request.steps.map((s) => (
        <li key={s.order} className="flex items-start gap-2 text-sm" data-step-state={s.decision ?? (s.order === currentOrder ? "current" : "waiting")}>
          <span className="mt-0.5 shrink-0">
            {s.decision === "APPROVED" ? (
              <Check size={15} className="text-green-600" />
            ) : s.decision === "REJECTED" ? (
              <X size={15} className="text-red-600" />
            ) : s.order === currentOrder ? (
              <Clock size={15} className="text-amber-500" />
            ) : (
              <Circle size={13} className="mt-0.5 text-neutral-300 dark:text-neutral-600" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-neutral-800 dark:text-neutral-100">
              第 {s.order} 關 · {s.kindLabel}
              <span className="ml-2 text-xs text-neutral-500 dark:text-neutral-400">
                {s.decision ? `${s.decidedByName ?? "—"} ${s.decision === "APPROVED" ? "核准" : "退回"}${s.decidedAt ? `(${s.decidedAt.slice(0, 16).replace("T", " ")})` : ""}` : `等 ${s.approverNames.join("、")}`}
              </span>
            </div>
            {s.comment && <div className="text-xs text-neutral-500 dark:text-neutral-400">備註:{s.comment}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 申請內容(唯讀)。 */
export function ExpenseFacts({ request: r }: { request: ExpenseRequestDto }) {
  const row = (label: string, value: string | null) =>
    value ? (
      <div className="flex gap-3 py-1.5 text-sm">
        <dt className="w-24 shrink-0 text-neutral-500 dark:text-neutral-400">{label}</dt>
        <dd className="min-w-0 whitespace-pre-wrap break-words text-neutral-900 dark:text-neutral-100">{value}</dd>
      </div>
    ) : null;
  return (
    <dl className="divide-y divide-neutral-100 dark:divide-neutral-700" data-expense-facts>
      {row("申請人", r.applicantName ?? "—")}
      {row("類型", r.typeLabel)}
      {row("專案", r.boardName)}
      {row("階段", r.groupName)}
      {row("工作項", r.itemName)}
      {row("申請金額", money(r.amount))}
      {r.type === "TRAVEL" && row("出差期間", r.startDate && r.endDate ? `${r.startDate} ~ ${r.endDate}` : null)}
      {r.type === "TRAVEL" && row("出差地點", r.destination)}
      {row("廠商", r.vendor)}
      {row("費用產生日", r.costDate)}
      {row("事由", r.purpose)}
      {r.actualAmount !== null && row("實際金額", `${money(r.actualAmount)}${r.actualAmount === r.amount ? "" : `(比核准的${r.actualAmount > r.amount ? "多" : "少"} ${Math.abs(r.actualAmount - r.amount).toLocaleString("zh-TW")} 元)`}`)}
      {r.actualAmount !== null && row("實際發生日", r.actualDate)}
      {r.actualAmount !== null && row("核銷說明", r.settlementNote)}
      {r.settledAt && row("核銷時間", r.settledAt.slice(0, 16).replace("T", " "))}
    </dl>
  );
}
