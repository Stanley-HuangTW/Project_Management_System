"use client";

import { useEffect, useMemo, useState } from "react";
import { withWeekday } from "@/shared/lib/weekdayLabel";
import { Modal } from "@/shared/components/ui/Modal";
import { getBaselineSchedule, listBaselines, type BaselineVersion } from "@/lib/actions/baseline";
import { ensureScheduleSnapshot, getScheduleAt } from "@/lib/actions/scheduleSnapshot";
import { actionErrorMessage } from "@/shared/lib/userError";
import { compareSchedules, describeDelta, type CompareItem, type CompareKind, type ScheduleSnap } from "@/lib/scheduleCompare";

const CURRENT = "current";
/** 「指定日期」:那一天結束時的時程(系統每天自動留的快照)。 */
const DATE = "date";

const todayIso = () => {
  const d = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};
const daysAgoIso = (n: number) => new Date(Date.now() + 8 * 60 * 60 * 1000 - n * 86_400_000).toISOString().slice(0, 10);

type Loaded = { snap: Map<string, ScheduleSnap>; /** 指定日期實際用的是哪一天的快照;沒有快照是 null。 */ day?: string | null; earliest?: string | null };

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
 * 新舊時程比較:選兩個時間點(基準線的各版、目前時程,或任一個日期的時程),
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
  onOverlay,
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
  /** 給了就多一顆「在甘特圖上疊圖」:把「舊的」那一版當虛線半透明的長條,疊在目前的甘特圖上。 */
  onOverlay?: (overlay: { label: string; boardId: string; snaps: Map<string, ScheduleSnap> }) => void;
}) {
  const [boardId, setBoardId] = useState(boards[0]?.id ?? "");
  const [aId, setAId] = useState<string>("");
  const [bId, setBId] = useState<string>(CURRENT);
  const [dateA, setDateA] = useState<string>(() => daysAgoIso(7));
  const [dateB, setDateB] = useState<string>(() => todayIso());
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
        // 順手留一份今天的時程快照(跟最新一份一樣就不存),讓指定日期的歷史至少從今天開始。
        void ensureScheduleSnapshot(boardId).catch(() => undefined);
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

  // 選到的基準線 / 指定日期的時程(讀過的留著,來回切換不用重讀)。鍵:基準線編號,或 "看板|date:日期"。
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const keyOf = (id: string, date: string) => (id === DATE ? `${boardId}|date:${date}` : id);
  const keyA = keyOf(aId, dateA);
  const keyB = keyOf(bId, dateB);
  const needs = [
    [aId, keyA],
    [bId, keyB],
  ].filter(([id, key]) => id && id !== CURRENT && !(id === DATE && !/^\d{4}-\d{2}-\d{2}$/.test(key.split("date:")[1] ?? "")) && !loaded[key]);
  const needsKey = needs.map(([, key]) => key).join(",");
  useEffect(() => {
    if (!open || !needsKey) return;
    let cancelled = false;
    (async () => {
      for (const key of needsKey.split(",")) {
        try {
          if (key.includes("|date:")) {
            const [bid, date] = key.split("|date:");
            const at = await getScheduleAt(bid, date);
            if (cancelled) return;
            setLoaded((prev) => ({ ...prev, [key]: { snap: new Map(at.entries.map((e) => [e.itemId, { start: e.start, end: e.end }])), day: at.day, earliest: at.earliest } }));
          } else {
            const entries = await getBaselineSchedule(key);
            if (cancelled) return;
            setLoaded((prev) => ({ ...prev, [key]: { snap: new Map(entries.map((e) => [e.itemId, { start: e.start, end: e.end }])) } }));
          }
        } catch (e) {
          if (!cancelled) setError(actionErrorMessage(e, "讀不到那個時間點的時程"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, needsKey]);

  const loadedA = aId === CURRENT ? null : loaded[keyA];
  const loadedB = bId === CURRENT ? null : loaded[keyB];
  // 指定日期之前沒有任何快照:沒有東西可以比,畫面上寫明從哪天開始有。
  const noHistory = (id: string, l: Loaded | null | undefined) => id === DATE && !!l && l.day === null;
  const missingA = noHistory(aId, loadedA);
  const missingB = noHistory(bId, loadedB);
  const snapA = aId === CURRENT ? currentOf(boardId) : missingA ? undefined : loadedA?.snap;
  const snapB = bId === CURRENT ? currentOf(boardId) : missingB ? undefined : loadedB?.snap;
  const result = useMemo(
    () => (open && snapA && snapB ? compareSchedules(itemsOf(boardId), snapA, snapB) : null),
    // itemsOf / currentOf 每次渲染都是新的函式;內容跟著看板資料走,這裡只在選擇或讀到資料時重算。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, boardId, snapA, snapB]
  );
  const shown = result?.rows.filter((r) => !hidden.has(r.kind)) ?? [];

  const optionLabel = (id: string) => {
    if (id === CURRENT) return "目前時程";
    if (id === DATE) return `${dateA} 的時程`;
    const v = versions?.find((x) => x.id === id);
    return v ? `${v.name}(${withWeekday(v.capturedAt.slice(0, 10))})` : "舊版";
  };
  const canOverlay = !!onOverlay && !!snapA && bId === CURRENT && aId !== CURRENT;

  const label = (v: BaselineVersion) => `${v.name}${v.isActive ? "(目前採用)" : ""}`;
  const options = (versions ?? []).map((v) => (
    <option key={v.id} value={v.id}>
      {label(v)}・{withWeekday(v.capturedAt.slice(0, 10))}
    </option>
  ));
  /** 指定日期的說明:實際用了哪一天的快照,或那天之前沒有紀錄。 */
  const dateNote = (id: string, l: Loaded | null | undefined, date: string) => {
    if (id !== DATE || !l) return null;
    if (l.day === null) {
      return l.earliest ? `${date} 之前沒有時程紀錄,最早從 ${l.earliest} 開始。` : "還沒有任何時程紀錄:系統每天夜裡自動留一份,從今天開始累積。";
    }
    return l.day === date ? null : `用 ${l.day} 的時程(那天之後到 ${date} 沒有變動)。`;
  };
  const dateNoteA = dateNote(aId, loadedA, dateA);
  const dateNoteB = dateNote(bId, loadedB, dateB);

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
          選兩個時間點——某一版基準線、目前時程,或<b>任一個日期</b>(系統每天夜裡自動留一份時程,指定日期看的是那一天結束時的樣子)——列出開始日或完成日有變動的工作項。差幾天用日曆天算,正數是比較晚。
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
              <option value={DATE}>指定日期…</option>
              <option value={CURRENT}>目前時程</option>
            </select>
          </label>
          {aId === DATE && (
            <input data-compare-a-date type="date" value={dateA} max={todayIso()} onChange={(e) => setDateA(e.target.value)} className={`${selectClass}`} />
          )}
          <label className="block text-xs text-neutral-500 dark:text-neutral-400">
            新的
            <select data-compare-b value={bId} onChange={(e) => setBId(e.target.value)} className={`${selectClass} mt-1 block`}>
              <option value={CURRENT}>目前時程</option>
              {options}
              <option value={DATE}>指定日期…</option>
            </select>
          </label>
          {bId === DATE && (
            <input data-compare-b-date type="date" value={dateB} max={todayIso()} onChange={(e) => setDateB(e.target.value)} className={`${selectClass}`} />
          )}
        </div>
        {(dateNoteA || dateNoteB) && (
          <p data-compare-date-note className="text-xs text-amber-700 dark:text-amber-300">
            {dateNoteA && <span className="mr-3">舊的:{dateNoteA}</span>}
            {dateNoteB && <span>新的:{dateNoteB}</span>}
          </p>
        )}

        {error && <p className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

        {versions !== null && versions.length === 0 && aId === "" && (
          <p data-compare-empty className="rounded-md border border-dashed border-neutral-200 py-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            這個看板還沒有基準線。可以把「舊的」選成「指定日期」,或到「設定」頁的基準線卡片建立一版,之後時程改了就能拿來比。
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

            {onOverlay && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  data-compare-overlay
                  disabled={!canOverlay}
                  onClick={() => {
                    if (!snapA) return;
                    onOverlay({ label: optionLabel(aId), boardId, snaps: snapA });
                    onOpenChange(false);
                  }}
                  className="rounded-md border border-blue-300 px-2.5 py-1 text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40"
                >
                  在甘特圖上疊圖
                </button>
                <span className="text-neutral-500 dark:text-neutral-400">
                  {canOverlay ? "舊的畫成虛線外框(蓋在目前的長條上,新舊起訖的差距看得到)、目前的維持實線,直接在甘特圖上對照;還可以只列出有差異的項目。" : "疊圖是「舊的」對「目前時程」:把「新的」選成目前時程才能用。"}
                </span>
              </div>
            )}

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
