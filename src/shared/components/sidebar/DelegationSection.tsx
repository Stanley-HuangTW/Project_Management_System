"use client";

import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { useCallback, useEffect, useState } from "react";
import {
  addDelegate,
  getDelegationState,
  removeDelegate,
  startDelegation,
  type DelegationState,
} from "@/shared/actions/delegation";
import { periodLabel } from "@/shared/lib/delegation";
import { localeDateTimeWithWeekday } from "@/shared/lib/weekdayLabel";
import { knownErrorMessage } from "@/shared/lib/userError";

const field =
  "min-w-0 rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900";

/**
 * 個人資料視窗的「代理人」:
 *  - 我的代理人:指定誰可以用我的身分處理工作項與簽核(可以訂開始與結束時間,台北時間),隨時可以取消;
 *  - 我可以代理:別人指定我當代理人的,按「切換」就以他的身分操作(畫面最上方有常駐橫幅、可一鍵退出);
 *  - 代理人替我做的事:最近 20 筆,代理人動的手都在這裡(也在稽核軌跡,註記「代理人代為操作」)。
 * 代理期間不能刪除資料、不能改對方的密碼與個人資料、不能再指定代理人。三個系統共用。
 */
export function DelegationSection() {
  const [state, setState] = useState<DelegationState | null>(null);
  const [pick, setPick] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showLog, setShowLog] = useState(false);

  const reload = useCallback(async () => setState(await getDelegationState()), []);
  useEffect(() => {
    let cancelled = false;
    void getDelegationState().then((s) => {
      if (!cancelled) setState(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(work: () => Promise<{ error?: string }>, reloadPage = false) {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (result.error) {
        setError(result.error);
        return;
      }
      if (reloadPage) {
        window.location.reload();
        return;
      }
      await reload();
    } catch (err) {
      setError(knownErrorMessage(err, "操作失敗"));
    } finally {
      setBusy(false);
    }
  }

  if (!state || state.impersonating) return null;

  return (
    <div data-delegation className="mt-4 border-t border-neutral-100 pt-4 dark:border-neutral-700">
      <p className="mb-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">代理人</p>
      <p className="mb-2 text-[11px] text-neutral-500 dark:text-neutral-400">
        指定代理人之後,他可以用你的身分處理你的工作項與簽核;留言、簽核與稽核紀錄都會註記是代理人代為操作。
        代理期間不能刪除資料、不能改你的密碼與個人資料、不能再指定代理人;你可以隨時取消。專案管理、費用申請、ISSUE TRACKER 三個系統通用。
      </p>
      {error && <div className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      {state.mine.length > 0 && (
        <ul className="mb-2 space-y-1">
          {state.mine.map((m) => (
            <li key={m.userId} data-delegate-row={m.userId} className="flex items-center justify-between gap-2 rounded bg-neutral-50 px-2 py-1 text-sm dark:bg-neutral-800">
              <span className="min-w-0 truncate text-neutral-800 dark:text-neutral-100">
                {m.name}
                <span className="ml-1 text-[11px] text-neutral-400">
                  {periodLabel(m)}
                  {m.status !== "active" && `(${m.status === "pending" ? "尚未開始" : "已結束"})`}
                </span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => removeDelegate(m.userId))}
                className="shrink-0 text-xs text-red-600 hover:underline disabled:opacity-50"
              >
                取消
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <SearchableSelect
          value={pick}
          onChange={setPick}
          options={state.candidates.map((u) => ({ value: u.id, label: u.name }))}
          placeholder="指定代理人…"
          className={`${field} flex-1`}
          aria-label="代理人"
        />
        <label className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          開始
          <input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} className={field} title="開始時間(台北時間);不填 = 立刻開始" />
        </label>
        <label className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          結束
          <input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className={field} title="結束時間(台北時間);不填 = 直到取消" />
        </label>
        <button
          type="button"
          disabled={!pick || busy}
          onClick={() =>
            void run(async () => {
              const result = await addDelegate(pick, { startAt: startAt || null, endAt: endAt || null });
              if (!result.error) {
                setPick("");
                setStartAt("");
                setEndAt("");
              }
              return result;
            })
          }
          className="shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          指定
        </button>
      </div>

      {state.asDelegate.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">我可以代理</p>
          <ul className="space-y-1">
            {state.asDelegate.map((p) => (
              <li key={p.userId} className="flex items-center justify-between gap-2 rounded bg-amber-50 px-2 py-1 text-sm dark:bg-amber-950/30">
                <span className="min-w-0 truncate text-neutral-800 dark:text-neutral-100">
                  {p.name}
                  <span className="ml-1 text-[11px] text-neutral-400">
                    {periodLabel(p)}
                    {p.status === "pending" && "(尚未開始)"}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy || p.status !== "active"}
                  data-start-delegation={p.userId}
                  onClick={() => void run(() => startDelegation(p.userId), true)}
                  className="shrink-0 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-medium text-neutral-900 hover:bg-amber-300 disabled:opacity-50"
                >
                  切換成代理他
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.recent.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setShowLog((v) => !v)} className="text-xs text-blue-600 hover:underline">
            {showLog ? "收起" : "看"}代理人替我做的事(最近 {state.recent.length} 筆)
          </button>
          {showLog && (
            <ul data-delegated-log className="mt-1 max-h-48 space-y-1 overflow-auto text-[11px] text-neutral-600 dark:text-neutral-300">
              {state.recent.map((l) => (
                <li key={l.id} className="rounded bg-neutral-50 px-2 py-1 dark:bg-neutral-800">
                  <span className="text-neutral-400">{localeDateTimeWithWeekday(l.at)}</span> {l.delegateName}:{l.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
