import Link from "next/link";
import { REQUEST_STATUS_LABELS } from "@/systems/materials/lib/materialsFlow";
import type { RequestListRow } from "@/systems/materials/lib/requestsServer";
import { StatusBadge } from "@/systems/materials/components/materialsUi";

/** 申請單清單(伺服器端畫):每張一列,進度用「幾筆待處理 / 處理中 / 已下單 / 已到貨」。 */
export function RequestsTable({ rows, empty, showApplicant }: { rows: RequestListRow[]; empty: string; showApplicant: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      <table className="w-full min-w-[900px] text-left text-sm">
        <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
          <tr>
            <th className="px-3 py-2 font-medium">單號</th>
            <th className="px-3 py-2 font-medium">事由</th>
            {showApplicant && <th className="px-3 py-2 font-medium">申請人</th>}
            <th className="px-3 py-2 font-medium">專案</th>
            <th className="px-3 py-2 font-medium">希望備齊</th>
            <th className="px-3 py-2 font-medium">狀態</th>
            <th className="px-3 py-2 font-medium">備料進度</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-neutral-100 last:border-0 dark:border-neutral-800" data-testid="request-row">
              <td className="whitespace-nowrap px-3 py-2">
                <Link href={`/materials/${r.id}`} className="font-medium text-blue-600 hover:underline">
                  {r.number}
                </Link>
              </td>
              <td className="px-3 py-2">
                {r.title}
                {r.urgent && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] text-red-700 dark:bg-red-950 dark:text-red-300">急</span>}
              </td>
              {showApplicant && <td className="px-3 py-2">{r.applicantName}</td>}
              <td className="px-3 py-2">{r.boardName ?? <span className="text-neutral-400">一般備料</span>}</td>
              <td className={`whitespace-nowrap px-3 py-2 ${r.overdue ? "font-medium text-red-600" : ""}`}>
                {r.neededBy ?? ""}
                {r.overdue && <span className="ml-1 text-[10px]">有逾期</span>}
              </td>
              <td className="px-3 py-2">
                <StatusBadge status={r.status} label={REQUEST_STATUS_LABELS[r.status]} />
                {r.returned > 0 && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] text-red-700 dark:bg-red-950 dark:text-red-300">{r.returned} 筆被退回</span>}
              </td>
              <td className="px-3 py-2 text-xs text-neutral-600 dark:text-neutral-300">
                {r.status === "DRAFT" ? (
                  <span className="text-neutral-400">尚未送出</span>
                ) : (
                  <>
                    待處理 {r.progress.pending}・處理中 {r.progress.working}・已下單 {r.progress.ordered}・已到貨 {r.progress.received}
                    <span className="text-neutral-400">/{r.progress.total}</span>
                  </>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={showApplicant ? 7 : 6} className="px-3 py-8 text-center text-sm text-neutral-400">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
