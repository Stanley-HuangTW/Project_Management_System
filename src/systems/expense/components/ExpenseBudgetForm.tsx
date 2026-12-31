"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { submitExpenseBudgetRequest } from "@/systems/expense/actions/expenseBudget";
import { ADDITION_CATEGORIES, MANUAL_BUDGET_CATEGORIES, MANUAL_BUDGET_LABELS, MAX_ADDITIONS, nreDeltaFor, type AdditionInput, type ApprovedCell, type BudgetLine, type ManualCell, type ManualInput, type ResubmitFields } from "@/systems/expense/lib/expenseBudget";
import { money } from "@/systems/expense/components/expenseUi";
import { actionErrorMessage } from "@/shared/lib/userError";

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 超支的地方帶過來的追加內容(還可以改)。 */
export type AdditionPrefill = { phaseId: string; category: string; amount: string };

type AdditionRow = AdditionPrefill & { id: number; name: string; reason: string };

const emptyRow = (id: number, over: Partial<AdditionRow> = {}): AdditionRow => ({ id, phaseId: "", category: "", name: "", amount: "", reason: "", ...over });

/**
 * 專案預算申請單的送出:追加預算(原本沒考慮到、或金額不夠,填要增加的金額與原因),手動設定「出差費用」與「物料設備-測試」各階段的核准預算(NRE、人力表、BOM 都沒有這兩類),
 * 加上說明和送出按鈕。自動帶入的內容由伺服器重新讀取,不信畫面上的數字;手動設定的金額也由伺服器對照現況檢查。
 * resubmit:修改被退回的那一張(同一個單號),先帶回上次填的內容,送出時可以附一句回覆。
 */
export function ExpenseBudgetForm({ boardId, disabled, total, cells, lines, approvedCells, prefill, resubmit }: { boardId: string; disabled: boolean; total: number; cells: ManualCell[]; lines: BudgetLine[]; approvedCells: ApprovedCell[]; prefill?: AdditionPrefill; resubmit?: { id: string; numberLabel: string; note: string; fields: ResubmitFields } }) {
  const router = useRouter();
  const { confirm, notify } = useDialogs();
  const [note, setNote] = useState(resubmit?.note ?? "");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  // 每一格(階段 × 類別)輸入的「設定後金額」(字串,空白 = 不動);每個階段一個說明。
  const [amounts, setAmounts] = useState<Record<string, string>>(resubmit?.fields.amounts ?? {});
  const [descs, setDescs] = useState<Record<string, string>>(resubmit?.fields.descs ?? {});
  const phases = [...new Map(cells.map((c) => [c.phaseId, c.phaseName])).entries()];
  const key = (c: Pick<ManualCell, "phaseId" | "category">) => `${c.phaseId}|${c.category}`;

  const manual: ManualInput[] = cells.flatMap((c) => {
    const raw = (amounts[key(c)] ?? "").trim();
    if (raw === "") return [];
    const amount = Number(raw);
    return Number.isFinite(amount) && amount === c.current ? [] : [{ phaseId: c.phaseId, category: c.category, amount: Number.isFinite(amount) ? amount : NaN, description: descs[c.phaseId] ?? "" }];
  });
  const manualDelta = manual.reduce((t, m) => t + (Number.isFinite(m.amount) ? m.amount - (cells.find((c) => c.phaseId === m.phaseId && c.category === m.category)?.current ?? 0) : 0), 0);
  const [rows, setRows] = useState<AdditionRow[]>(() => (resubmit ? resubmit.fields.additions.map((a, i) => emptyRow(i + 1, a)) : prefill ? [emptyRow(1, prefill)] : []));
  // 整列都沒填的不送;填了一部分的由伺服器指出缺什麼。
  const filled = rows.filter((r) => r.name.trim() || r.reason.trim() || r.amount.trim());
  const additions: AdditionInput[] = filled.map((r) => ({ phaseId: r.phaseId, category: r.category, name: r.name, reason: r.reason, amount: Number(r.amount) }));
  const additionTotal = additions.reduce((t, a) => t + (Number.isFinite(a.amount) ? a.amount : 0), 0);
  const update = (id: number, over: Partial<AdditionRow>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...over } : r)));
  /** 這一列的「原核准」:那一格目前的核准預算,加上前面幾列已經追加的。 */
  const beforeOf = (index: number) => {
    const row = rows[index];
    const cell = approvedCells.find((c) => c.phaseId === row.phaseId && c.category === row.category);
    if (!cell) return null;
    return cell.current + rows.slice(0, index).reduce((t, r) => t + (r.phaseId === row.phaseId && r.category === row.category ? Number(r.amount) || 0 : 0), 0);
  };
  const grand = total + manualDelta + additionTotal;
  const nothing = lines.length === 0 && manual.length === 0 && additions.length === 0;

  async function submit() {
    const what = resubmit ? `確定重新送出 ${resubmit.numberLabel} 嗎?從第一關重簽。` : "確定送出專案預算申請嗎?";
    const ok = await confirm(`${what}這次帶入核准預算的增減合計 ${grand.toLocaleString("zh-TW")} 元,依預設簽核流程簽核,最後一關核准後才會寫進專案的核准預算。`, { title: resubmit ? "重新送出預算申請" : "送出專案預算申請", confirmLabel: "送出" });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await submitExpenseBudgetRequest(boardId, note, manual, additions, resubmit ? { id: resubmit.id, reply } : undefined);
      if (result.error || !result.id) {
        await notify(result.error ?? "無法送出", { title: "無法送出" });
        return;
      }
      router.push(`/expense/budget/${result.id}`);
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "送出失敗,請稍後再試"), { title: "無法送出" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-expense-budget-form>
      {phases.length > 0 && (
        <section id="addition" className="scroll-mt-4 rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900" data-budget-addition>
          <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">追加預算(選填)</h2>
          <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
            專案開始時沒考慮到的費用,或原本的預算不夠:填<strong>要增加的金額</strong>(不是增加後的總額)和原因,簽核通過後加到那個階段的核准預算上。人力請改人力表,不在這裡追加。
          </p>
          {rows.length > 0 && (
            <ul className="space-y-2">
              {rows.map((r, index) => {
                const before = beforeOf(index);
                const amount = Number(r.amount);
                return (
                  <li key={r.id} className="rounded-md border border-neutral-200 p-2 dark:border-neutral-700" data-addition-row>
                    <div className="grid gap-2 md:grid-cols-[8rem_11rem_1fr_8rem_auto]">
                      <select value={r.phaseId} onChange={(e) => update(r.id, { phaseId: e.target.value })} className={inputClass} aria-label="階段" data-addition="phase">
                        <option value="">選階段</option>
                        {phases.map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <select value={r.category} onChange={(e) => update(r.id, { category: e.target.value })} className={inputClass} aria-label="類別" data-addition="category">
                        <option value="">選類別</option>
                        {ADDITION_CATEGORIES.map((c) => (
                          <option key={c.category} value={c.category}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} maxLength={200} placeholder="項目名稱" className={inputClass} aria-label="項目名稱" data-addition="name" />
                      <input type="number" min={1} step={1} value={r.amount} onChange={(e) => update(r.id, { amount: e.target.value })} placeholder="追加金額" className={`${inputClass} text-right`} aria-label="追加金額" data-addition="amount" />
                      <button type="button" onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))} className="justify-self-end rounded p-1 text-neutral-400 hover:text-red-600" aria-label="刪除這一列追加" data-addition-remove>
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <input value={r.reason} onChange={(e) => update(r.id, { reason: e.target.value })} maxLength={500} placeholder="追加的原因(必填,簽核的人會看到)" className={`${inputClass} mt-2`} aria-label="追加原因" data-addition="reason" />
                    {before !== null && (
                      <p className="mt-1 text-xs tabular-nums text-neutral-500 dark:text-neutral-400" data-addition-preview>
                        原核准 {money(before)} → 追加後 {money(before + (amount > 0 ? amount : 0))}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length < MAX_ADDITIONS && (
            <button type="button" onClick={() => setRows((all) => [...all, emptyRow(Math.max(0, ...all.map((r) => r.id)) + 1)])} className="mt-2 flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400" data-addition-add>
              <Plus size={13} />
              加一列追加項目
            </button>
          )}
          {additions.length > 0 && <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-300">追加 {additions.length} 列,合計 +{additionTotal.toLocaleString("zh-TW")} 元。</p>}
        </section>
      )}
      {phases.length > 0 && (
        <section className="rounded-md border border-neutral-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900" data-budget-manual>
          <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">手動設定各階段的出差費用與物料設備-測試預算(選填)</h2>
          <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
            沒有列在 NRE 報價單裡的「出差費用」和「物料設備-測試」預算,在這裡填各階段要的金額,跟上面的內容一起請老闆簽核,核准後才算核准預算。填的是<strong>設定後的金額</strong>(不是增加多少),留白就不動。上面清單裡同一階段同一類的 NRE 報價<strong>另外加上去</strong>,不用填在這裡。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-xs text-neutral-500 dark:text-neutral-400">
                <tr>
                  <th className="px-2 py-1 text-left font-medium">階段</th>
                  {MANUAL_BUDGET_CATEGORIES.map((c) => (
                    <th key={c} className="px-2 py-1 text-left font-medium">
                      {MANUAL_BUDGET_LABELS[c]}(目前 → 設定後)
                    </th>
                  ))}
                  <th className="px-2 py-1 text-left font-medium">說明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
                {phases.map(([phaseId, phaseName]) => (
                  <tr key={phaseId} data-manual-phase={phaseId}>
                    <td className="whitespace-nowrap px-2 py-1.5 font-medium text-neutral-800 dark:text-neutral-100">{phaseName}</td>
                    {MANUAL_BUDGET_CATEGORIES.map((category) => {
                      const cell = cells.find((c) => c.phaseId === phaseId && c.category === category)!;
                      const nre = nreDeltaFor(lines, phaseId, category);
                      const typed = (amounts[key(cell)] ?? "").trim();
                      const after = (typed === "" ? cell.current : Number(typed)) + nre;
                      return (
                        <td key={category} className="px-2 py-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="w-24 shrink-0 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">{cell.current === 0 ? "—" : money(cell.current)}</span>
                            <span className="text-neutral-300">→</span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={amounts[key(cell)] ?? ""}
                              onChange={(e) => setAmounts((a) => ({ ...a, [key(cell)]: e.target.value }))}
                              placeholder="不動"
                              className={`${inputClass} w-28 text-right`}
                              data-manual-amount={key(cell)}
                            />
                          </div>
                          {nre !== 0 && Number.isFinite(after) && (
                            <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300" data-manual-nre={key(cell)}>
                              NRE 報價另{nre > 0 ? "加" : "減"} {money(Math.abs(nre))},核准後 {money(Math.max(0, after))}
                            </p>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5">
                      <input value={descs[phaseId] ?? ""} onChange={(e) => setDescs((d) => ({ ...d, [phaseId]: e.target.value }))} maxLength={200} placeholder="例如:EVT1 出差 3 次 / 測試設備" className={inputClass} data-manual-desc={phaseId} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {manual.length > 0 && <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-300">手動設定 {manual.length} 格,增減 {manualDelta >= 0 ? "+" : ""}{manualDelta.toLocaleString("zh-TW")} 元。</p>}
        </section>
      )}
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">說明(給簽核的人看,選填)</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
          data-field="note"
        />
      </label>
      {resubmit && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">回覆簽核人:這次改了什麼(選填,改過的項目與金額系統會自己列出來)</span>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} maxLength={4000} className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100" data-field="reply" />
        </label>
      )}
      <button type="button" disabled={busy || disabled || nothing} onClick={() => void submit()} data-expense-budget-submit className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        {resubmit ? "重新送出" : "送出申請"}
      </button>
    </div>
  );
}
