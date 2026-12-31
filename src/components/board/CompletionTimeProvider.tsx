"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Modal } from "@/shared/components/ui/Modal";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { actionErrorMessage } from "@/shared/lib/userError";
import {
  getCompletionContext,
  saveCompletionTime,
  type CompletionContext,
  type CompletionTarget,
} from "@/lib/actions/completionTime";
import { MAX_COMPLETION_HOURS, spreadBackwards, type SpreadRow } from "@/lib/completionTime";

/** 按下「確認並完成」之後拿到的函式:完成動作成功了再呼叫,把工時存起來。null = 取消,不要完成。 */
export type CommitTime = () => Promise<void>;
type AskCompletionTime = (target: CompletionTarget, options?: { intro?: string }) => Promise<CommitTime | null>;

const Ctx = createContext<AskCompletionTime | null>(null);

export function useCompletionTime(): AskCompletionTime {
  return useContext(Ctx) ?? (async () => async () => {});
}

type Pending = { target: CompletionTarget; intro?: string; context: CompletionContext };

export function CompletionTimeProvider({ children }: { children: React.ReactNode }) {
  const { notify } = useDialogs();
  const [pending, setPending] = useState<Pending | null>(null);
  const resolver = useRef<((commit: CommitTime | null) => void) | null>(null);

  const finish = useCallback((commit: CommitTime | null) => {
    resolver.current?.(commit);
    resolver.current = null;
    setPending(null);
  }, []);

  const ask = useCallback<AskCompletionTime>(
    async (target, options) => {
      let context: Awaited<ReturnType<typeof getCompletionContext>>;
      try {
        context = await getCompletionContext(target);
      } catch (err) {
        context = { error: actionErrorMessage(err, "讀不到工時資料,請重新整理後再試一次。") };
      }
      if ("error" in context) {
        await notify(context.error, { title: "無法完成" });
        return null;
      }
      const loaded = context;
      resolver.current?.(null);
      return new Promise<CommitTime | null>((resolve) => {
        resolver.current = resolve;
        setPending({ target, intro: options?.intro, context: loaded });
      });
    },
    [notify]
  );

  function confirm(target: CompletionTarget, rows: SpreadRow[], note: string) {
    finish(async () => {
      if (rows.length === 0) return;
      let error: string | undefined;
      try {
        ({ error } = await saveCompletionTime(target, rows.map((r) => ({ date: r.date, hours: r.hours })), note));
      } catch (err) {
        error = actionErrorMessage(err, "儲存失敗");
      }
      if (error) await notify(`已經切成完成,但工時沒有存到:${error}。請到「工時」頁補登。`, { title: "工時沒有存到" });
    });
  }

  return (
    <Ctx.Provider value={ask}>
      {children}
      {pending && (
        <Modal open onOpenChange={(open) => !open && finish(null)} title="填寫工時後完成">
          <CompletionTimeForm
            key={JSON.stringify(pending.target)}
            pending={pending}
            onCancel={() => finish(null)}
            onConfirm={(rows, note) => confirm(pending.target, rows, note)}
          />
        </Modal>
      )}
    </Ctx.Provider>
  );
}

const WEEKDAYS = "日一二三四五六";
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
const INPUT =
  "rounded-md border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 px-2 py-1 text-sm outline-none focus:border-blue-500";

function CompletionTimeForm({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: Pending;
  onCancel: () => void;
  onConfirm: (rows: SpreadRow[], note: string) => void;
}) {
  const { target, intro, context } = pending;
  const { existing } = context;
  const [hoursText, setHoursText] = useState("");
  const [rows, setRows] = useState<(SpreadRow & { text: string })[]>([]);
  const [unallocated, setUnallocated] = useState(0);
  const [note, setNote] = useState(target.kind === "item" ? "" : `待辦:${context.title}`);
  const hasLogged = existing.total > 0;
  const hoursRef = useRef<HTMLInputElement>(null);
  // 這個視窗常常疊在工作項視窗上面:autoFocus 會被下層視窗搶回去,等新視窗接手焦點後再指定。
  useEffect(() => {
    const timer = setTimeout(() => hoursRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);

  function changeTotal(value: string) {
    setHoursText(value);
    const hours = Number(value);
    const spread =
      Number.isFinite(hours) && hours > 0 && hours <= MAX_COMPLETION_HOURS
        ? spreadBackwards({
            endDate: context.endDate,
            hours,
            hoursPerDay: context.hoursPerDay,
            logged: context.logged,
            holidays: new Set(context.holidays),
          })
        : { rows: [], unallocated: 0 };
    setRows(spread.rows.map((r) => ({ ...r, text: String(r.hours) })));
    setUnallocated(spread.unallocated);
  }

  const typed = hoursText.trim() === "" ? 0 : Number(hoursText);
  const filled = rows.map((r) => ({ ...r, hours: Number(r.text || 0) }));
  const total = filled.reduce((sum, r) => sum + (Number.isFinite(r.hours) ? r.hours : 0), 0);
  const error =
    !Number.isFinite(typed) || typed < 0 || !Number.isInteger(typed * 4)
      ? "時數以 0.25 小時為單位"
      : typed > MAX_COMPLETION_HOURS
        ? `一次最多填 ${MAX_COMPLETION_HOURS} 小時`
        : unallocated > 0
          ? `往前排不下,還有 ${unallocated} 小時沒有地方放`
          : filled.some((r) => !Number.isFinite(r.hours) || r.hours < 0 || !Number.isInteger(r.hours * 4))
            ? "每天的時數以 0.25 小時為單位"
            : filled.some((r) => r.already + r.hours > 24)
              ? "有一天超過 24 小時"
              : null;
  const ready = !error && (total > 0 || hasLogged);
  const kindLabel = target.kind === "item" ? "工作項" : "待辦事項";

  return (
    <form
      data-completion-time
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onConfirm(filled.filter((r) => r.hours > 0), note);
      }}
      className="space-y-3 text-sm text-neutral-700 dark:text-neutral-200"
    >
      {intro && <p>{intro}</p>}
      <p>
        {kindLabel}「<span className="font-medium">{context.title}</span>」要切成完成,請填你花的工時。
      </p>
      {hasLogged && (
        <p data-completion-existing className="rounded-md bg-neutral-100 dark:bg-neutral-800 px-3 py-2 text-xs">
          已經登記 <span className="font-semibold">{existing.total}</span> 小時
          {target.kind === "item" && (
            <>
              :待辦事項合計 {existing.fromTodos}、直接登記 {Math.round((existing.total - existing.fromTodos - existing.fromChildren) * 100) / 100}
              {existing.fromChildren > 0 && `、子項目 ${existing.fromChildren}`}
            </>
          )}
          (其中你自己 {existing.mine})。沒有額外花時間可以留空。
        </p>
      )}
      <label className="flex items-center gap-2">
        <span>{hasLogged ? "額外時數" : "花費時數"}</span>
        <input
          ref={hoursRef}
          type="number"
          min="0"
          step="0.25"
          inputMode="decimal"
          value={hoursText}
          onChange={(e) => changeTotal(e.target.value)}
          className={`w-28 ${INPUT}`}
          aria-label={hasLogged ? "額外時數" : "花費時數"}
        />
        <span className="text-xs text-neutral-400 dark:text-neutral-500">小時</span>
      </label>

      {rows.length > 0 && (
        <div className="max-h-56 overflow-y-auto rounded-md border border-neutral-200 dark:border-neutral-700">
          <table data-completion-rows className="w-full text-xs">
            <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="px-3 py-1 text-left font-medium">日期</th>
                <th className="px-3 py-1 text-right font-medium">當天已登記</th>
                <th className="px-3 py-1 text-right font-medium">這次填</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.date} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td className="px-3 py-1">
                    {row.date}(週{weekdayOf(row.date)})
                  </td>
                  <td className="px-3 py-1 text-right text-neutral-400 dark:text-neutral-500">{row.already}</td>
                  <td className="px-3 py-1 text-right">
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      value={row.text}
                      onChange={(e) => setRows((list) => list.map((r) => (r.date === row.date ? { ...r, text: e.target.value } : r)))}
                      aria-label={`${row.date} 的時數`}
                      className={`w-20 text-right ${INPUT}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="text-right text-xs">合計 {Math.round(total * 100) / 100} 小時</p>}

      <label className="flex items-center gap-2">
        <span className="shrink-0">備註</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={`min-w-0 flex-1 ${INPUT}`} aria-label="備註" />
      </label>

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        從今天往前排,每天最多 {context.hoursPerDay} 小時(含當天已登記的),跳過週末與公司假日;每天的時數可以再改。
        工時照一般規定送主管核准。
      </p>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
        >
          取消(不完成)
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          確認並完成
        </button>
      </div>
    </form>
  );
}
