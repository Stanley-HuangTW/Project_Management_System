"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getProtoTimelineView } from "@/lib/actions/protoTimeline";
import { buildTimelineLayout, mondayOfIso, type ProtoTimelineMachine } from "@/lib/protoSchedule";
import { taipeiTodayIso } from "@/shared/lib/timesheet";

const WEEK_PX = 26;
const FALLBACK_COLOR = "#fdab3d";

/** #rrggbb 才採用,其餘用預設色;withAlpha 給樣機那一列的淺色摘要長條。 */
function barColor(hex: string, light: boolean): string {
  const ok = /^#[0-9a-fA-F]{6}$/.test(hex.trim());
  const base = ok ? hex.trim() : FALLBACK_COLOR;
  return light ? `${base}66` : base;
}

/**
 * 樣機時程:每台樣機一列(淺色長條 = 底下任務最早 ~ 最晚),底下是使用這台樣機的工作項(深色長條),
 * 右邊每一週一欄(週一的月/日)。長條照階段的顏色;日期來自看板甘特圖的開始日與工期(沒設的任務畫不出長條,列在最下面提醒)。
 * 樣機那一列左邊的箭頭可以收合它的任務。跟 Excel 匯出的「樣機時程」同一份資料。
 */
export function ProtoTimelineView({ boardId }: { boardId: string }) {
  const [data, setData] = useState<{ phases: { id: string; name: string; color: string }[]; machines: ProtoTimelineMachine[] } | null | undefined>(undefined);
  const [phaseId, setPhaseId] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [thisMonday] = useState(() => mondayOfIso(taipeiTodayIso()));

  useEffect(() => {
    let cancelled = false;
    void getProtoTimelineView(boardId).then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  const layout = useMemo(() => buildTimelineLayout((data?.machines ?? []).filter((m) => !phaseId || m.phaseId === phaseId)), [data, phaseId]);

  if (data === undefined) return <p className="text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>;
  if (data === null) return <p className="text-sm text-neutral-400 dark:text-neutral-500">讀不到樣機時程</p>;

  const machineKeys = layout.rows.filter((r) => r.kind === "machine").map((r) => r.key);
  const allCollapsed = machineKeys.length > 0 && machineKeys.every((k) => collapsed.has(k));
  const visible = layout.rows.filter((r) => r.kind === "machine" || !collapsed.has(r.machineKey));
  const todayWeek = layout.weeks.indexOf(thisMonday);

  function toggle(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div data-proto-timeline className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
          階段
          <select
            value={phaseId}
            onChange={(e) => setPhaseId(e.target.value)}
            className="rounded-md border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-600 dark:bg-neutral-900"
          >
            <option value="">全部階段</option>
            {data.phases.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {machineKeys.length > 0 && (
          <button
            type="button"
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(machineKeys))}
            className="rounded-md px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            {allCollapsed ? "全部展開" : "全部收合"}
          </button>
        )}
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          每台樣機一列(淺色 = 底下任務最早 ~ 最晚),底下是使用它的工作項(深色);日期取自看板甘特圖的開始日與工期,工作項要在表格「使用樣機」欄選樣機才會出現在這裡。要匯出請用右上角的「匯出 Excel」。
        </p>
      </div>

      {layout.rows.length === 0 ? (
        <p className="text-sm text-neutral-400 dark:text-neutral-500">還沒有樣機。先在「樣機計畫」填各階段要幾台,工作項再到表格的「使用樣機」欄選用哪一台。</p>
      ) : (
        <div className="overflow-auto rounded-md border border-neutral-200 dark:border-neutral-700">
          <table className="border-collapse text-xs" style={{ minWidth: "100%" }}>
            <thead className="sticky top-0 z-[2] bg-neutral-50 dark:bg-neutral-800">
              <tr>
                <th rowSpan={2} className="sticky left-0 z-[3] min-w-64 border-b border-r border-neutral-200 bg-neutral-50 px-2 py-1 text-left font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                  樣機 / 任務
                </th>
                <th rowSpan={2} className="min-w-24 border-b border-r border-neutral-200 px-2 py-1 text-left font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">負責人</th>
                <th rowSpan={2} className="min-w-20 border-b border-r border-neutral-200 px-2 py-1 text-left font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">開始日</th>
                <th rowSpan={2} className="min-w-20 border-b border-r border-neutral-200 px-2 py-1 text-left font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">結束日</th>
                <th rowSpan={2} className="border-b border-r border-neutral-200 px-2 py-1 text-right font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">天</th>
                {layout.months.map((m) => (
                  <th key={m.label} colSpan={m.span} className="border-b border-l border-neutral-200 px-1 py-0.5 text-left font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">
                    {m.span >= 2 ? m.label : ""}
                  </th>
                ))}
              </tr>
              <tr>
                {layout.weeks.map((w, i) => (
                  <th
                    key={w}
                    title={`${w} 起這一週`}
                    style={{ minWidth: WEEK_PX, width: WEEK_PX }}
                    className={`border-b border-l border-neutral-200 px-0 py-0.5 text-center text-[9px] font-normal text-neutral-500 dark:border-neutral-700 ${i === todayWeek ? "bg-blue-100 dark:bg-blue-950" : ""}`}
                  >
                    {w.slice(8, 10)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const isMachine = row.kind === "machine";
                const rowBg = isMachine ? "bg-neutral-50 dark:bg-neutral-900" : "bg-white dark:bg-neutral-950";
                return (
                  <tr key={row.key} data-proto-timeline-row={row.kind} className={`${rowBg} border-b border-neutral-100 dark:border-neutral-800`}>
                    <td className={`sticky left-0 z-[1] min-w-64 border-r border-neutral-200 px-2 py-1 dark:border-neutral-700 ${rowBg}`}>
                      {isMachine ? (
                        <button type="button" onClick={() => toggle(row.key)} className="flex w-full items-center gap-1 text-left font-medium text-neutral-800 dark:text-neutral-100">
                          {collapsed.has(row.key) ? <ChevronRight size={12} className="shrink-0" /> : <ChevronDown size={12} className="shrink-0" />}
                          <span className="min-w-0 flex-1 truncate" title={`${row.product} · ${row.unit} · ${row.name}`}>
                            {row.name}
                          </span>
                          <span className="shrink-0 font-normal text-neutral-400">{row.taskCount} 項</span>
                        </button>
                      ) : (
                        <span className="block truncate pl-5 text-neutral-700 dark:text-neutral-200" title={row.name}>
                          {row.name}
                        </span>
                      )}
                    </td>
                    <td className="border-r border-neutral-200 px-2 py-1 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">{row.assignees.join("、")}</td>
                    <td className="border-r border-neutral-200 px-2 py-1 tabular-nums text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">{row.start ?? (isMachine ? "" : "未排程")}</td>
                    <td className="border-r border-neutral-200 px-2 py-1 tabular-nums text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">{row.end ?? ""}</td>
                    <td className="border-r border-neutral-200 px-2 py-1 text-right tabular-nums text-neutral-600 dark:border-neutral-700 dark:text-neutral-300">{row.days ?? ""}</td>
                    {layout.weeks.map((w, i) => {
                      const on = row.fromWeek !== null && row.toWeek !== null && i >= row.fromWeek && i <= row.toWeek;
                      return (
                        <Fragment key={w}>
                          <td
                            className={`border-l border-neutral-100 p-0 dark:border-neutral-800 ${i === todayWeek && !on ? "bg-blue-50 dark:bg-blue-950/40" : ""}`}
                            style={on ? { backgroundColor: barColor(row.phaseColor, isMachine) } : undefined}
                            title={on ? `${row.name}:${row.start} ~ ${row.end}` : undefined}
                          />
                        </Fragment>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {layout.truncated && <p className="text-xs text-amber-600 dark:text-amber-400">時間軸超過兩年,後面的週沒有畫出來(日期欄位仍是完整的)。</p>}
      {layout.undated > 0 && (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">有 {layout.undated} 個任務還沒有開始日或工期(列上標「未排程」),畫不出長條;到看板的甘特圖設好就會出現。</p>
      )}
    </div>
  );
}
