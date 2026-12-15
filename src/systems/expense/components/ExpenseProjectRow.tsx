"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getExpenseProjectPhases, type ExpenseProjectPhaseRow } from "@/systems/expense/actions/expense";
import { money } from "@/systems/expense/components/expenseUi";
import type { ProjectOverviewRow } from "@/systems/expense/lib/expenseOverview";

type PhaseState = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ok"; phases: ExpenseProjectPhaseRow[] };

/**
 * 「看各階段」:這個專案每個預算階段的核准預算 / 已核准・尚未發生 / 已發生 / 剩餘(各階段可以再展開類別)。
 * 花費歸到階段要靠預算階段對應到看板上的工作項;沒歸到任何階段的數字另外列一列「未歸階段」,各階段加起來就等於專案的合計。
 */
function PhaseBreakdown({ row: r, categoryLabels }: { row: ProjectOverviewRow; categoryLabels: Record<string, string> }) {
  const [state, setState] = useState<PhaseState>({ status: "idle" });
  const [openPhase, setOpenPhase] = useState<string | null>(null);
  async function load() {
    setState({ status: "loading" });
    try {
      setState({ status: "ok", phases: await getExpenseProjectPhases(r.boardId) });
    } catch {
      setState({ status: "error", message: "讀取失敗,請稍後再試" });
    }
  }
  if (state.status !== "ok") {
    return (
      <div className="ml-5 mt-2">
        <button type="button" onClick={() => void load()} disabled={state.status === "loading"} data-project-phases-load className="text-xs text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-400">
          {state.status === "loading" ? "讀取中…" : "看各階段(EVT1、EVT2…)"}
        </button>
        {state.status === "error" && <span className="ml-2 text-xs text-red-600">{state.message}</span>}
      </div>
    );
  }
  const sum = (p: ExpenseProjectPhaseRow, k: "budget" | "committed" | "spent") => Object.values(p.rows).reduce((t, c) => t + c[k], 0);
  const phases = state.phases;
  const unB = r.budget - phases.reduce((t, p) => t + sum(p, "budget"), 0);
  const unC = r.committed - phases.reduce((t, p) => t + sum(p, "committed"), 0);
  const unS = r.spent - phases.reduce((t, p) => t + sum(p, "spent"), 0);
  const cell = "py-1 text-right tabular-nums";
  const redIf = (remaining: number) => (remaining < 0 ? "font-medium text-red-600" : "");
  return (
    <div className="ml-5 mt-3" data-project-phases>
      <p className="mb-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">各階段</p>
      <table className="w-full min-w-[620px] text-xs">
        <thead className="text-neutral-500 dark:text-neutral-400">
          <tr>
            <th className="py-1 text-left font-medium">階段</th>
            <th className="py-1 text-right font-medium">核准預算</th>
            <th className="py-1 text-right font-medium">已核准・尚未發生</th>
            <th className="py-1 text-right font-medium">已發生</th>
            <th className="py-1 text-right font-medium">剩餘</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
          {phases.flatMap((p) => {
            const b = sum(p, "budget");
            const c = sum(p, "committed");
            const s = sum(p, "spent");
            const open = openPhase === p.phaseId;
            const cats = Object.keys(p.rows).filter((k) => p.rows[k].budget || p.rows[k].committed || p.rows[k].spent);
            const head = (
              <tr key={p.phaseId} data-phase-row={p.phaseId}>
                <td className="py-1 text-neutral-800 dark:text-neutral-100">
                  <button type="button" onClick={() => setOpenPhase(open ? null : p.phaseId)} aria-expanded={open} className="flex items-center gap-1" data-phase-toggle>
                    {open ? <ChevronDown size={12} className="text-neutral-400" /> : <ChevronRight size={12} className="text-neutral-400" />}
                    {p.phaseName}
                    {!p.linked && (
                      <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200" title="這個階段還沒對應到看板上的工作項,花費歸不到這個階段">
                        未對應工作項
                      </span>
                    )}
                  </button>
                </td>
                <td className={cell}>{money(b)}</td>
                <td className={cell}>{money(c)}</td>
                <td className={cell}>{money(s)}</td>
                <td className={`${cell} ${redIf(b - c - s)}`}>{money(b - c - s)}</td>
              </tr>
            );
            const detail = open
              ? cats.map((k) => {
                  const x = p.rows[k];
                  return (
                    <tr key={p.phaseId + "-" + k} className="text-neutral-500 dark:text-neutral-400" data-phase-category={k}>
                      <td className="py-1 pl-5">{categoryLabels[k] ?? k}</td>
                      <td className={cell}>{money(x.budget)}</td>
                      <td className={cell}>{money(x.committed)}</td>
                      <td className={cell}>{money(x.spent)}</td>
                      <td className={`${cell} ${redIf(x.budget - x.committed - x.spent)}`}>{money(x.budget - x.committed - x.spent)}</td>
                    </tr>
                  );
                })
              : [];
            return [head, ...detail];
          })}
          {(unB !== 0 || unC !== 0 || unS !== 0) && (
            <tr data-phase-unassigned className="text-neutral-500 dark:text-neutral-400">
              <td className="py-1" title="沒有歸到任何預算階段的預算與花費(例如沒選階段的申請、階段沒對應工作項)">
                未歸階段
              </td>
              <td className={cell}>{money(unB)}</td>
              <td className={cell}>{money(unC)}</td>
              <td className={cell}>{money(unS)}</td>
              <td className={cell}>{money(unB - unC - unS)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** 專案花費的一個專案:一列總數,點名稱前面的箭頭展開「各類別」(再按「看各階段」看每個預算階段與階段裡的類別),看總數是哪幾個加起來的。 */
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
            <PhaseBreakdown row={r} categoryLabels={categoryLabels} />
            <p className="ml-5 mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">人力不含在內(由核准工時自動算,在專案管理系統的預算頁看),所以這裡的核准預算比預算頁的「核准預算」總數少人力那一列。</p>
          </td>
        </tr>
      )}
    </>
  );
}
