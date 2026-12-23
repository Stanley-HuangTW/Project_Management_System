"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { UserSelect } from "@/components/ui/UserSelect";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import type { UserOption } from "@/shared/types/board";
import { addTraceRow, deleteTraceRow, listTraceRows, updateTraceRow, type TraceRowData, type TraceView } from "@/lib/actions/trace";
import { TRACE_STATUS_LABELS, TRACE_TEXT_FIELDS, traceMissing, type TraceLike, type TraceStatusValue } from "@/lib/traceability";

const cell = "w-full rounded border bg-transparent px-1.5 py-1 text-xs outline-none focus:border-blue-500 disabled:opacity-60";
const filled = "border-neutral-200 dark:border-neutral-700";
/** 空格標黃:任何一格空白就是潛在漏項。 */
const empty = "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40";

/** DFM / DFR 追溯表。version 變了(閘門資料重讀)就跟著重讀;改了東西回呼 onChanged 讓閘門的放行條件更新。 */
export function TraceTable({ boardId, staff, version, onChanged }: { boardId: string; staff: UserOption[]; version: unknown; onChanged: () => Promise<void> }) {
  const { notify, confirm } = useDialogs();
  const [view, setView] = useState<TraceView | null>(null);

  const reload = useCallback(async () => setView(await listTraceRows(boardId)), [boardId]);
  useEffect(() => {
    let cancelled = false;
    void listTraceRows(boardId).then((v) => {
      if (!cancelled) setView(v);
    });
    return () => {
      cancelled = true;
    };
  }, [boardId, version]);

  async function run(work: () => Promise<{ error?: string }>) {
    const result = await work();
    if (result.error) await notify(result.error, { title: "無法更新追溯表" });
    await reload();
    await onChanged();
  }
  const save = (id: string, patch: Partial<TraceLike>) => void run(() => updateTraceRow(id, patch));

  if (!view) return null;
  const incomplete = view.rows.filter((r) => traceMissing(r).length > 0).length;
  const closedGates = new Set(view.gates.filter((g) => g.closed).map((g) => g.id));

  return (
    <section data-trace-table className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">DFM / DFR 追溯表</h3>
        <span className="text-xs text-neutral-500 dark:text-neutral-400">
          {view.rows.length} 列{incomplete > 0 && `,${incomplete} 列沒填齊`}。掛在某一關的列沒填齊或未結案,那一關不能放行。
        </span>
        {view.rows.length > 0 && (
          <a href={`/api/trace-export?boardId=${boardId}`} className="ml-auto flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800">
            <Download size={12} /> 匯出 Excel
          </a>
        )}
        <button type="button" data-trace-add onClick={() => void run(() => addTraceRow(boardId))} className={`${view.rows.length > 0 ? "" : "ml-auto "}flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700`}>
          <Plus size={12} /> 新增一列
        </button>
      </div>

      {view.rows.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[1200px] border-separate border-spacing-1 text-xs">
            <thead>
              <tr className="text-left text-neutral-500 dark:text-neutral-400">
                {TRACE_TEXT_FIELDS.map((f) => (
                  <th key={f.key} className="font-medium">
                    {f.label}
                  </th>
                ))}
                <th className="w-36 font-medium">負責人</th>
                <th className="w-40 font-medium">關卡</th>
                <th className="w-24 font-medium">狀態</th>
                <th className="w-6" />
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row: TraceRowData) => {
                const locked = !!row.gateId && closedGates.has(row.gateId);
                return (
                  <tr key={row.id} data-trace-row={row.id} className="align-top">
                    {TRACE_TEXT_FIELDS.map((f) => (
                      <td key={f.key}>
                        <textarea
                          key={row[f.key]}
                          defaultValue={row[f.key]}
                          rows={2}
                          disabled={locked}
                          aria-label={f.label}
                          onBlur={(e) => e.target.value.trim() !== row[f.key] && save(row.id, { [f.key]: e.target.value })}
                          className={`${cell} ${row[f.key] ? filled : empty}`}
                        />
                      </td>
                    ))}
                    <td>
                      <UserSelect
                        users={staff}
                        value={row.ownerId ?? ""}
                        disabled={locked}
                        onChange={(ownerId) => save(row.id, { ownerId: ownerId || null })}
                        emptyLabel="未指定"
                        aria-label="負責人"
                        className={`${cell} ${row.ownerId ? filled : empty}`}
                      />
                    </td>
                    <td>
                      <select value={row.gateId ?? ""} disabled={locked} onChange={(e) => save(row.id, { gateId: e.target.value || null })} aria-label="關卡" className={`${cell} dark:bg-neutral-900 ${row.gateId ? filled : empty}`}>
                        <option value="">未指定</option>
                        {view.gates.map((g) => (
                          <option key={g.id} value={g.id} disabled={g.closed && g.id !== row.gateId}>
                            {g.name}
                            {g.closed ? "(已放行)" : ""}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select value={row.status} disabled={locked} onChange={(e) => save(row.id, { status: e.target.value as TraceStatusValue })} aria-label="狀態" className={`${cell} dark:bg-neutral-900 ${filled}`}>
                        {Object.entries(TRACE_STATUS_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {row.canDelete && !locked && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirm("刪除這一列?", { title: "刪除", confirmLabel: "刪除", danger: true })) await run(() => deleteTraceRow(row.id));
                          }}
                          className="rounded p-1 text-neutral-400 hover:text-red-600"
                          aria-label="刪除這一列"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
