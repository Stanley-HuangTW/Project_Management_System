"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { money } from "@/systems/expense/components/expenseUi";
import type { ProjectOverviewRow } from "@/systems/expense/lib/expenseOverview";

/** 專案花費的一個專案:一列總數,點名稱前面的箭頭展開「各類別」的核准預算 / 已核准・尚未發生 / 已發生 / 剩餘,看總數是哪幾個類別加起來的。 */
export function ExpenseProjectRow({ row: r, categoryLabels, isAdmin }: { row: ProjectOverviewRow; categoryLabels: Record<string, string>; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
  return (
    <>
      <tr data-project-row={r.boardId} className={r.isOver ? "bg-red-50/60 dark:bg-red-950/20" : ""}>
        <td className="max-w-[260px] px-3 py-2 text-neutral-900 dark:text-neutral-100">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-project-toggle className="flex max-w-full items-center gap-1 text-left" title="展開各類別">
            {open ? <ChevronDown size={14} className="shrink-0 text-neutral-400" /> : <ChevronRight size={14} className="shrink-0 text-neutral-400" />}
            <span className="truncate">{r.boardName}</span>
          </button>
          {r.noBudget && <span className="ml-5 mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">還沒編預算</span>}
        </td>
        <td className={num}>{money(r.budget)}</td>
        <td className={num}>{money(r.committed)}</td>
        <td className={num}>{money(r.spent)}</td>
        <td className={`${num} font-medium ${r.isOver ? "text-red-600" : "text-green-700 dark:text-green-400"}`} data-remaining>
          {r.noBudget ? "—" : money(r.remaining)}
        </td>
        <td className={`${num} text-neutral-600 dark:text-neutral-300`}>{r.usedPct === null ? "—" : `${r.usedPct}%`}</td>
        <td className={`${num} text-neutral-600 dark:text-neutral-300`}>{r.pendingCount > 0 ? `${r.pendingCount} 件 / ${money(r.pendingAmount)}` : "—"}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right text-xs">
          {isAdmin && (
            <>
              <Link href={`/expense/all?board=${r.boardId}`} className="text-blue-700 hover:underline dark:text-blue-400">
                申請
              </Link>
              <span className="mx-1 text-neutral-300">·</span>
            </>
          )}
          <Link href={`/boards/${r.boardId}?view=budget`} className="text-blue-700 hover:underline dark:text-blue-400">
            預算頁
          </Link>
        </td>
      </tr>
      {open && (
        <tr data-project-breakdown={r.boardId} className="bg-neutral-50/70 dark:bg-neutral-800/40">
          <td colSpan={8} className="px-3 py-2">
            <table className="ml-5 w-[calc(100%-1.25rem)] min-w-[620px] text-xs">
              <thead className="text-neutral-500 dark:text-neutral-400">
                <tr>
                  <th className="py-1 text-left font-medium">類別</th>
                  <th className="py-1 text-right font-medium">核准預算</th>
                  <th className="py-1 text-right font-medium">已核准・尚未發生</th>
                  <th className="py-1 text-right font-medium">已發生</th>
                  <th className="py-1 text-right font-medium">剩餘</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
                {r.categories.map((c) => (
                  <tr key={c.category} data-category={c.category}>
                    <td className="py-1 text-neutral-800 dark:text-neutral-100">{categoryLabels[c.category] ?? c.category}</td>
                    <td className="py-1 text-right tabular-nums">{money(c.budget)}</td>
                    <td className="py-1 text-right tabular-nums">{money(c.committed)}</td>
                    <td className="py-1 text-right tabular-nums">{money(c.spent)}</td>
                    <td className={`py-1 text-right tabular-nums ${c.remaining < 0 ? "font-medium text-red-600" : ""}`}>{money(c.remaining)}</td>
                  </tr>
                ))}
                {r.categories.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-1 text-neutral-400">
                      還沒有費用類別的預算或往來。
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="font-medium">
                <tr className="border-t border-neutral-200 dark:border-neutral-600">
                  <td className="py-1">合計(不含人力)</td>
                  <td className="py-1 text-right tabular-nums">{money(r.budget)}</td>
                  <td className="py-1 text-right tabular-nums">{money(r.committed)}</td>
                  <td className="py-1 text-right tabular-nums">{money(r.spent)}</td>
                  <td className="py-1 text-right tabular-nums">{money(r.remaining)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="ml-5 mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">人力不含在內(由核准工時自動算,在專案管理系統的預算頁看),所以這裡的核准預算比預算頁的「核准預算」總數少人力那一列。</p>
          </td>
        </tr>
      )}
    </>
  );
}
