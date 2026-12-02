"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { getBaselineSchedule, listBaselines, type BaselineVersion } from "@/lib/actions/baseline";
import { actionErrorMessage } from "@/lib/userError";
import { compareSchedules, describeDelta, type CompareItem, type CompareKind, type ScheduleSnap } from "@/lib/scheduleCompare";

const CURRENT = "current";

const KIND_LABEL: Record<CompareKind, string> = {
  later: "延後",
  earlier: "提前",
  changed: "開始日變動",
  added: "新排入",
  removed: "不再有日期",
};
const KIND_CLASS: Record<CompareKind, string> = {
  later: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
  earlier: "bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300",
  changed: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  added: "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
  removed: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
};
const KINDS: CompareKind[] = ["later", "earlier", "changed", "added", "removed"];

const selectClass =
  "rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900";

const fmtDate = (iso: string | undefined) => (iso ? iso.slice(2).replace(/-/g, "/") : "—");
const deltaClass = (d: number | null) =>
  d === null || d === 0 ? "text-neutral-400 dark:text-neutral-500" : d > 0 ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400";

/**
 * 新舊時程比較:選兩個時間點(兩版基準線,或某一版基準線對「目前」的時程),
 * 列出開始日或完成日有變動的所有工作項:前後的起訖、各差幾天、是延後還是提前。
 * 看板的甘特圖直接比這一個看板;專案群組的甘特圖多一個「看板」下拉,一次比一個看板(基準線是各看板各自存的)。
 */
export function ScheduleCompareDialog({
  open,
  onOpenChange,
  boards,
  itemsOf,
  currentOf,
  onJump,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boards: { id: string; name: string }[];
  /** 這個看板看得到的工作項,照分組、WBS 排好。 */
  itemsOf: (boardId: string) => CompareItem[];
  /** 「目前」的時程:跟甘特圖上畫的一樣。 */
  currentOf: (boardId: string) => Map<string, ScheduleSnap>;
  /** 點某一列:關掉視窗,到甘特圖上那個工作項。 */
  onJump: (boardId: string, itemId: string) => void;
}) {
  const [boardId, setBoardId] = useState(boards[0]?.id ?? "");
  const [aId, setAId] = useState<string>("");
  const [bId, setBId] = useState<string>(CURRENT);
  const [hidden, setHidden] = useState<Set<CompareKind>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // 這個看板有哪幾版基準線。
  const [versionsOf, setVersionsOf] = useState<{ boardId: string; versions: BaselineVersion[] } | null>(null);
  const versions = versionsOf?.boardId === boardId ? versionsOf.versions : null;
  useEffect(() => {
    if (!open || !boardId) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await listBaselines(boardId);
        if (cancelled) return;
        setVersionsOf({ boardId, versions: list });
        // 預設:舊的 = 目前採用的基準線(沒有就最新的一版),新的 = 目前時程。
        setAId((list.find((v) => v.isActive) ?? list[0])?.id ?? "");
        setBId(CURRENT);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(actionErrorMessage(e, "讀不到基準線"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, boardId]);

  // 選到的基準線的日期(讀過的留著,來回切換不用重讀)。
  const [loaded, setLoaded] = useState<Record<string, Map<string, ScheduleSnap>>>({});
  const needs = [aId, bId].filter((id) => id && id !== CURRENT && !loaded[id]);
  const needsKey = needs.join(",");
  useEffect(() => {
    if (!open || !needsKey) return;
    let cancelled = false;
    (async () => {
      for (const id of needsKey.split(",")) {
        try {
          const entries = await getBaselineSchedule(id);
          if (cancelled) return;
          setLoaded((prev) => ({ ...prev, [id]: new Map(entries.map((e) => [e.itemId, { start: e.start, end: e.end }])) }));
        } catch (e) {
          if (!cancelled) setError(actionErrorMessage(e, "讀不到基準線的日期"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, needsKey]);

  const snapA = aId === CURRENT ? currentOf(boardId) : loaded[aId];
  const snapB = bId === CURRENT ? currentOf(boardId) : loaded[bId];
  const result = useMemo(
    () => (open && snapA && snapB ? compareSchedules(itemsOf(boardId), snapA, snapB) : null),
    // itemsOf / currentOf 每次渲染都是新的函式;內容跟著看板資料走,這裡只在選擇或讀到資料時重算。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, boardId, snapA, snapB]
  );
  const shown = result?.rows.filter((r) => !hidden.has(r.kind)) ?? [];

  const label = (v: BaselineVersion) => `${v.name}${v.isActive ? "(目前採用)" : ""}`;
  const options = (versions ?? []).map((v) => (
    <option key={v.id} value={v.id}>
      {label(v)}・{v.capturedAt.slice(0, 10)}
    </option>
  ));

  function toggle(kind: CompareKind) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="新舊時程比較" size="xl">
      <div data-schedule-compare className="space-y-3">
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          選兩個時間點(基準線每建立一次就留下一版),列出開始日或完成日有變動的工作項。差幾天用日曆天算,正數是比較晚。
        </p>

        <div className="flex flex-wrap items-end gap-3">
          {boards.length > 1 && (
            <label className="block text-xs text-neutral-500 dark:text-neutral-400">
              看板
              <select
                data-compare-board
                value={boardId}
                onChange={(e) => {
                  setBoardId(e.target.value);
                  setAId("");
                  setBId(CURRENT);
                  setHidden(new Set());
                }}
                className={`${selectClass} mt-1 block`}
              >
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-xs text-neutral-500 dark:text-neutral-400">
            舊的(比較基準)
            <select data-compare-a value={aId} onChange={(e) => setAId(e.target.value)} className={`${selectClass} mt-1 block`}>
              {aId === "" && <option value="">(選擇)</option>}
              {options}
              <option value={CURRENT}>目前時程</option>
            </select>
          </label>
          <label className="block text-xs text-neutral-500 dark:text-neutral-400">
            新的
            <select data-compare-b value={bId} onChange={(e) => setBId(e.target.value)} className={`${selectClass} mt-1 block`}>
              <option value={CURRENT}>目前時程</option>
              {options}
            </select>
          </label>
        </div>

        {error && <p className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

        {versions !== null && versions.length === 0 && (
          <p data-compare-empty className="rounded-md border border-dashed border-neutral-200 py-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            這個看板還沒有基準線。到「設定」頁的基準線卡片建立一版,之後時程改了就能拿來比。
          </p>
        )}

        {result && (
          <>
            <div data-compare-summary className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-neutral-600 dark:text-neutral-300">
                共比對 {result.summary.total} 個有日期的工作項,<b>{result.summary.changed}</b> 個有變動、{result.summary.unchanged} 個沒變。
              </span>
              {KINDS.filter((k) => result.summary.byKind[k] > 0).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-compare-kind={k}
                  onClick={() => toggle(k)}
                  aria-pressed={!hidden.has(k)}
                  title="點一下隱藏 / 顯示這一類"
                  className={`rounded-full px-2 py-0.5 ${KIND_CLASS[k]} ${hidden.has(k) ? "opacity-40 line-through" : ""}`}
                >
                  {KIND_LABEL[k]} {result.summary.byKind[k]}
                </button>
              ))}
            </div>

            {result.rows.length === 0 ? (
              <p className="rounded-md border border-dashed border-neutral-200 py-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
                這兩個時間點之間,沒有工作項的日期變動。
              </p>
            ) : (
              <div className="max-h-[50vh] overflow-auto rounded-md border border-neutral-200 dark:border-neutral-700">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-neutral-50 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">工作項</th>
                      <th className="px-2 py-1.5 text-left font-medium">舊的 開始 → 完成</th>
                      <th className="px-2 py-1.5 text-left font-medium">新的 開始 → 完成</th>
                      <th className="px-2 py-1.5 text-right font-medium">開始</th>
                      <th className="px-2 py-1.5 text-right font-medium">完成</th>
                      <th className="px-2 py-1.5 text-left font-medium">變動</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr
                        key={r.item.id}
                        data-compare-row={r.item.id}
                        onClick={() => onJump(boardId, r.item.id)}
                        title="點一下:到甘特圖上這個工作項"
                        className="cursor-pointer border-t border-neutral-100 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/60"
                      >
                        <td className="px-2 py-1.5">
                          <div className="font-medium text-neutral-800 dark:text-neutral-100">
                            <span className="mr-1 text-neutral-400 dark:text-neutral-500">{r.item.wbs}</span>
                            {r.item.name}
                          </div>
                          <div className="text-[10px] text-neutral-400 dark:text-neutral-500">{r.item.group}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{r.a ? `${fmtDate(r.a.start)} → ${fmtDate(r.a.end)}` : "—"}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{r.b ? `${fmtDate(r.b.start)} → ${fmtDate(r.b.end)}` : "—"}</td>
                        <td className={`whitespace-nowrap px-2 py-1.5 text-right ${deltaClass(r.startDelta)}`}>{describeDelta(r.startDelta)}</td>
                        <td className={`whitespace-nowrap px-2 py-1.5 text-right ${deltaClass(r.endDelta)}`}>{describeDelta(r.endDelta)}</td>
                        <td className="px-2 py-1.5">
                          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 ${KIND_CLASS[r.kind]}`}>{KIND_LABEL[r.kind]}</span>
                          {r.spanDelta ? (
                            <span className="ml-1 whitespace-nowrap text-[10px] text-neutral-400 dark:text-neutral-500">
                              工期 {r.spanDelta > 0 ? "+" : "−"}{Math.abs(r.spanDelta)} 天
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
