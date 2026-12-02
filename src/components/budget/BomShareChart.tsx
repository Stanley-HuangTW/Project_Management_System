"use client";

import { useState } from "react";
import { formatBomMoney } from "@/lib/cost";
import { pieSlicePath, type ShareLevel, type ShareSlice } from "@/lib/bomShare";

/** 色盤:最多 10 塊 + 灰色的「其他」。相鄰的顏色差很多,圓餅上看得出一塊一塊。 */
const COLORS = ["#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#6366f1"];
const OTHER_COLOR = "#9ca3af";

export type ShareChartMode = "pie" | "bar";

const colorOf = (s: ShareSlice, i: number) => (s.other ? OTHER_COLOR : COLORS[i % COLORS.length]);
const fmtPct = (pct: number) => `${pct.toFixed(1)}%`;

/**
 * 零件占整份 BOM 單台成本的百分比:圓餅圖或長條圖(可切換),右邊 / 下面是同一份數字的圖例。
 * 每一塊的金額是單台、台幣;占比跟表格的「占比(%)」欄同一份數字。
 */
export function BomShareChart({
  slices,
  totalTwd,
  mode,
  onMode,
  level,
  onLevel,
  depthCount,
}: {
  slices: ShareSlice[];
  totalTwd: number;
  mode: ShareChartMode;
  onMode: (mode: ShareChartMode) => void;
  level: ShareLevel;
  onLevel: (level: ShareLevel) => void;
  /** 這份 BOM 最深有幾層:「第 N 層」的選項到這裡為止。 */
  depthCount: number;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const tabClass = (on: boolean) =>
    `rounded px-2 py-1 text-xs ${on ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"}`;

  const arcs = slices.map((s, i) => {
    const before = slices.slice(0, i).reduce((sum, x) => sum + x.pct, 0);
    return { s, i, start: (before / 100) * Math.PI * 2, end: ((before + s.pct) / 100) * Math.PI * 2 };
  });

  return (
    <div data-bom-share-chart className="space-y-3 rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium text-neutral-800 dark:text-neutral-100">
          零件占比 <span className="ml-1 text-xs font-normal text-neutral-500 dark:text-neutral-400">單台合計 {formatBomMoney(totalTwd)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
            看哪一層
            <select
              data-bom-share-level
              value={String(level)}
              onChange={(e) => onLevel(e.target.value === "leaf" ? "leaf" : Number(e.target.value))}
              className="rounded-md border border-neutral-300 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
              title="第 N 層:每一列連同它的子項目算一塊;最底層零件:每個沒有子項目的列一塊"
            >
              {Array.from({ length: depthCount }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  第 {i + 1} 層
                </option>
              ))}
              <option value="leaf">最底層零件</option>
            </select>
          </label>
          <div className="flex gap-1 rounded-md border border-neutral-200 p-0.5 dark:border-neutral-700" role="group" aria-label="圖的種類">
            <button type="button" data-bom-share-mode="pie" onClick={() => onMode("pie")} className={tabClass(mode === "pie")}>
              圓餅圖
            </button>
            <button type="button" data-bom-share-mode="bar" onClick={() => onMode("bar")} className={tabClass(mode === "bar")}>
              長條圖
            </button>
          </div>
        </div>
      </div>

      {slices.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 py-8 text-center text-xs text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">
          還沒有金額可以算占比(零件的單價與數量都填了才會有)。
        </p>
      ) : mode === "pie" ? (
        <div className="flex flex-wrap items-center gap-6">
          <svg data-bom-share-pie viewBox="0 0 200 200" className="h-48 w-48 shrink-0" role="img" aria-label="零件占比圓餅圖">
            {arcs.map(({ s, i, start, end }) => (
              <path
                key={s.id}
                d={pieSlicePath(100, 100, hover === s.id ? 96 : 92, start, end)}
                fill={colorOf(s, i)}
                stroke="white"
                strokeWidth={1.5}
                onMouseEnter={() => setHover(s.id)}
                onMouseLeave={() => setHover(null)}
                data-bom-share-slice={s.id}
              >
                <title>{`${s.label}:${fmtPct(s.pct)}(${formatBomMoney(s.twd)})`}</title>
              </path>
            ))}
          </svg>
          <Legend slices={slices} hover={hover} onHover={setHover} />
        </div>
      ) : (
        <div data-bom-share-bars className="space-y-1.5">
          {slices.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2 text-xs" onMouseEnter={() => setHover(s.id)} onMouseLeave={() => setHover(null)}>
              <span className="w-40 shrink-0 truncate text-right text-neutral-700 dark:text-neutral-200" title={s.label}>
                {s.label}
              </span>
              <div className="h-5 flex-1 rounded bg-neutral-100 dark:bg-neutral-800">
                <div
                  data-bom-share-bar={s.id}
                  className="h-full rounded"
                  style={{ width: `${Math.max(s.pct, 0.5)}%`, backgroundColor: colorOf(s, i), opacity: hover && hover !== s.id ? 0.55 : 1 }}
                  title={`${s.label}:${fmtPct(s.pct)}(${formatBomMoney(s.twd)})`}
                />
              </div>
              <span className="w-14 shrink-0 text-right tabular-nums text-neutral-700 dark:text-neutral-200">{fmtPct(s.pct)}</span>
              <span className="w-24 shrink-0 text-right tabular-nums text-neutral-500 dark:text-neutral-400">{formatBomMoney(s.twd)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Legend({ slices, hover, onHover }: { slices: ShareSlice[]; hover: string | null; onHover: (id: string | null) => void }) {
  return (
    <ul className="min-w-[16rem] flex-1 space-y-1 text-xs">
      {slices.map((s, i) => (
        <li
          key={s.id}
          className={`flex items-center gap-2 rounded px-1 py-0.5 ${hover === s.id ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
          onMouseEnter={() => onHover(s.id)}
          onMouseLeave={() => onHover(null)}
        >
          <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: colorOf(s, i) }} />
          <span className="min-w-0 flex-1 truncate text-neutral-700 dark:text-neutral-200" title={s.label}>
            {s.label}
          </span>
          <span className="w-14 shrink-0 text-right tabular-nums text-neutral-700 dark:text-neutral-200">{fmtPct(s.pct)}</span>
          <span className="w-24 shrink-0 text-right tabular-nums text-neutral-500 dark:text-neutral-400">{formatBomMoney(s.twd)}</span>
        </li>
      ))}
    </ul>
  );
}
