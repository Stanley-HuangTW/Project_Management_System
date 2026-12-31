"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/shared/components/ui/Modal";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { actionErrorMessage } from "@/shared/lib/userError";
import {
  getBulkCompletionContext,
  getCompletionContext,
  saveCompletionTime,
  type BulkCompletionContext,
  type CompletionContext,
  type CompletionTarget,
} from "@/lib/actions/completionTime";
import { MAX_COMPLETION_HOURS, spreadBackwards, spreadMany, type SpreadRow } from "@/lib/completionTime";

/** 按下「確認並完成」之後拿到的函式:完成動作成功了再呼叫,把工時存起來。null = 取消,不要完成。 */
export type CommitTime = () => Promise<void>;
/** logOnly:只填工時、不切成完成(協作單位用)。 */
type AskCompletionTime = (target: CompletionTarget, options?: { intro?: string; logOnly?: boolean }) => Promise<CommitTime | null>;

/** 批次版:動作做完後,傳入實際改到的項目;回傳沒存成功的說明(空陣列 = 都存好了)。 */
export type CommitBulkTime = (appliedIds: string[]) => Promise<string[]>;
type AskBulkCompletionTime = (items: { id: string; parentId: string | null }[]) => Promise<CommitBulkTime | null>;

const Ctx = createContext<{ ask: AskCompletionTime; askBulk: AskBulkCompletionTime } | null>(null);

export function useCompletionTime(): AskCompletionTime {
  return useContext(Ctx)?.ask ?? (async () => async () => {});
}

export function useBulkCompletionTime(): AskBulkCompletionTime {
  return useContext(Ctx)?.askBulk ?? (async () => async () => []);
}

type Pending = { target: CompletionTarget; intro?: string; logOnly?: boolean; context: CompletionContext };
type BulkPending = { context: BulkCompletionContext; parents: Record<string, string | null> };
type ItemRows = { itemId: string; rows: SpreadRow[] };

export function CompletionTimeProvider({ children }: { children: React.ReactNode }) {
  const { notify } = useDialogs();
  const [pending, setPending] = useState<Pending | null>(null);
  const [bulk, setBulk] = useState<BulkPending | null>(null);
  const resolver = useRef<((commit: CommitTime | null) => void) | null>(null);
  const bulkResolver = useRef<((commit: CommitBulkTime | null) => void) | null>(null);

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
        await notify(context.error, { title: options?.logOnly ? "無法填工時" : "無法完成" });
        return null;
      }
      const loaded = context;
      resolver.current?.(null);
      return new Promise<CommitTime | null>((resolve) => {
        resolver.current = resolve;
        setPending({ target, intro: options?.intro, logOnly: options?.logOnly, context: loaded });
      });
    },
    [notify]
  );

  const finishBulk = useCallback((commit: CommitBulkTime | null) => {
    bulkResolver.current?.(commit);
    bulkResolver.current = null;
    setBulk(null);
  }, []);

  const askBulk = useCallback<AskBulkCompletionTime>(
    async (items) => {
      let context: Awaited<ReturnType<typeof getBulkCompletionContext>>;
      try {
        context = await getBulkCompletionContext(items.map((i) => i.id));
      } catch (err) {
        context = { error: actionErrorMessage(err, "讀不到工時資料,請重新整理後再試一次。") };
      }
      if ("error" in context) {
        await notify(context.error, { title: "無法完成" });
        return null;
      }
      const loaded = context;
      bulkResolver.current?.(null);
      return new Promise<CommitBulkTime | null>((resolve) => {
        bulkResolver.current = resolve;
        setBulk({ context: loaded, parents: Object.fromEntries(items.map((i) => [i.id, i.parentId])) });
      });
    },
    [notify]
  );

  function confirmBulk(entries: ItemRows[], note: string, titles: Map<string, string>) {
    finishBulk(async (appliedIds) => {
      const applied = new Set(appliedIds);
      const failed: string[] = [];
      for (const entry of entries) {
        if (!applied.has(entry.itemId) || entry.rows.length === 0) continue;
        let error: string | undefined;
        try {
          const rows = entry.rows.map((r) => ({ date: r.date, hours: r.hours }));
          ({ error } = await saveCompletionTime({ kind: "item", itemId: entry.itemId }, rows, note));
        } catch (err) {
          error = actionErrorMessage(err, "儲存失敗");
        }
        if (error) failed.push(`「${titles.get(entry.itemId)}」的工時沒有存到:${error},請到「工時」頁補登`);
      }
      return failed;
    });
  }

  function confirm(target: CompletionTarget, rows: SpreadRow[], note: string, logOnly: boolean) {
    finish(async () => {
      if (rows.length === 0) return;
      let error: string | undefined;
      try {
        ({ error } = await saveCompletionTime(target, rows.map((r) => ({ date: r.date, hours: r.hours })), note));
      } catch (err) {
        error = actionErrorMessage(err, "儲存失敗");
      }
      if (error) await notify(`${logOnly ? "" : "已經切成完成,但"}工時沒有存到:${error}。請到「工時」頁補登。`, { title: "工時沒有存到" });
      else if (logOnly) await notify("工時已登記,可以在「工時」頁查看。", { title: "已儲存" });
    });
  }

  const value = useMemo(() => ({ ask, askBulk }), [ask, askBulk]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {bulk && (
        <Modal open onOpenChange={(open) => !open && finishBulk(null)} title="填寫工時後完成" size="lg">
          <BulkCompletionForm pending={bulk} onCancel={() => finishBulk(null)} onConfirm={confirmBulk} />
        </Modal>
      )}
      {pending && (
        <Modal open onOpenChange={(open) => !open && finish(null)} title={pending.logOnly ? "填寫工時" : "填寫工時後完成"}>
          <CompletionTimeForm
            key={JSON.stringify(pending.target)}
            pending={pending}
            onCancel={() => finish(null)}
            onConfirm={(rows, note) => confirm(pending.target, rows, note, !!pending.logOnly)}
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
  const { target, intro, logOnly, context } = pending;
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
  const ready = !error && (total > 0 || (hasLogged && !logOnly));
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
        {kindLabel}「<span className="font-medium">{context.title}</span>」{logOnly ? "" : "要切成完成,"}請填你花的工時。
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
          (其中你自己 {existing.mine})。{!logOnly && "沒有額外花時間可以留空。"}
        </p>
      )}
      <label className="flex items-center gap-2">
        <span>{hasLogged && !logOnly ? "額外時數" : "花費時數"}</span>
        <input
          ref={hoursRef}
          type="number"
          min="0"
          step="0.25"
          inputMode="decimal"
          value={hoursText}
          onChange={(e) => changeTotal(e.target.value)}
          className={`w-28 ${INPUT}`}
          aria-label={hasLogged && !logOnly ? "額外時數" : "花費時數"}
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
          {logOnly ? "取消" : "取消(不完成)"}
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {logOnly ? "儲存工時" : "確認並完成"}
        </button>
      </div>
    </form>
  );
}

function BulkCompletionForm({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: BulkPending;
  onCancel: () => void;
  onConfirm: (entries: ItemRows[], note: string, titles: Map<string, string>) => void;
}) {
  const { context, parents } = pending;
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => firstRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);

  const hours = context.items.map((item) => Number(texts[item.itemId]?.trim() || 0));
  const badInput = hours.some((h) => !Number.isFinite(h) || h < 0 || h > MAX_COMPLETION_HOURS || !Number.isInteger(h * 4));
  const spreads = badInput
    ? []
    : spreadMany({
        endDate: context.endDate,
        hours,
        hoursPerDay: context.hoursPerDay,
        logged: context.logged,
        holidays: new Set(context.holidays),
      });
  const unallocated = spreads.reduce((sum, s) => sum + s.unallocated, 0);

  // 有時數的工作項,它的上層(摘要)項目就不用另外填。
  const coveredByChild = new Set<string>();
  context.items.forEach((item, index) => {
    if (!(hours[index] > 0 || item.existing.total > 0)) return;
    for (let id = parents[item.itemId]; id && !coveredByChild.has(id); id = parents[id] ?? null) coveredByChild.add(id);
  });
  const satisfied = (itemId: string, index: number, logged: number) => hours[index] > 0 || logged > 0 || coveredByChild.has(itemId);
  const missing = context.items.filter((item, index) => !satisfied(item.itemId, index, item.existing.total)).length;
  const ready = !badInput && unallocated === 0 && missing === 0;

  const byDate = new Map<string, number>();
  for (const s of spreads) for (const row of s.rows) byDate.set(row.date, (byDate.get(row.date) ?? 0) + row.hours);
  const days = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  const total = hours.reduce((sum, h) => sum + (Number.isFinite(h) ? h : 0), 0);

  return (
    <form
      data-completion-bulk
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onConfirm(
          context.items.map((item, i) => ({ itemId: item.itemId, rows: spreads[i].rows })),
          note,
          new Map(context.items.map((item) => [item.itemId, item.title]))
        );
      }}
      className="space-y-3 text-sm text-neutral-700 dark:text-neutral-200"
    >
      <p>有 {context.items.length} 個工作項要切成完成,請分別填你花的工時。</p>
      <div className="max-h-60 overflow-y-auto rounded-md border border-neutral-200 dark:border-neutral-700">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
            <tr>
              <th className="px-3 py-1 text-left font-medium">工作項</th>
              <th className="px-3 py-1 text-right font-medium">已登記</th>
              <th className="px-3 py-1 text-right font-medium">這次填</th>
            </tr>
          </thead>
          <tbody>
            {context.items.map((item, index) => (
              <tr key={item.itemId} className="border-t border-neutral-100 dark:border-neutral-800 align-top">
                <td className="px-3 py-1">
                  {item.title}
                  {spreads[index]?.rows.length ? (
                    <span className="block text-[10px] text-neutral-400 dark:text-neutral-500">
                      {spreads[index].rows.map((r) => `${r.date.slice(5)} ${r.hours}h`).join("、")}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-1 text-right text-neutral-400 dark:text-neutral-500">
                  {item.existing.total}
                  {item.existing.fromTodos > 0 && <span className="block text-[10px]">待辦 {item.existing.fromTodos}</span>}
                </td>
                <td className="px-3 py-1 text-right">
                  <input
                    ref={index === 0 ? firstRef : undefined}
                    type="number"
                    min="0"
                    step="0.25"
                    inputMode="decimal"
                    value={texts[item.itemId] ?? ""}
                    onChange={(e) => setTexts((t) => ({ ...t, [item.itemId]: e.target.value }))}
                    placeholder={satisfied(item.itemId, index, item.existing.total) ? "可留空" : "必填"}
                    aria-label={`${item.title} 的時數`}
                    className={`w-20 text-right ${INPUT}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {days.length > 0 && (
        <p data-completion-days className="max-h-24 overflow-y-auto text-xs">
          合計 {Math.round(total * 100) / 100} 小時:
          {days.map(([date, h]) => `${date}(週${weekdayOf(date)}) ${Math.round(h * 100) / 100}h`).join("、")}
        </p>
      )}

      <label className="flex items-center gap-2">
        <span className="shrink-0">備註</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={`min-w-0 flex-1 ${INPUT}`} aria-label="備註" />
      </label>

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        照清單順序從今天往前排,每天最多 {context.hoursPerDay} 小時(含當天已登記的),跳過週末與公司假日。
        要改某一天的時數,送出後到「工時」頁調整。
      </p>
      {badInput && <p className="text-xs text-red-600 dark:text-red-400">時數要以 0.25 小時為單位,每項最多 {MAX_COMPLETION_HOURS} 小時</p>}
      {unallocated > 0 && <p className="text-xs text-red-600 dark:text-red-400">往前排不下,還有 {unallocated} 小時沒有地方放</p>}
      {!badInput && missing > 0 && <p className="text-xs text-neutral-500 dark:text-neutral-400">還有 {missing} 個工作項沒填時數</p>}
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
