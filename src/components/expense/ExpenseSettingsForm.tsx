"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useDialogs } from "@/components/ui/DialogProvider";
import { saveExpenseSettings, type ExpenseSettingsDto } from "@/lib/actions/expense";
import { EXPENSE_STEP_KINDS, EXPENSE_STEP_LABELS, type ExpenseStepKind } from "@/lib/expense";
import { actionErrorMessage } from "@/lib/userError";

const inputClass =
  "rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 每一種申請的關卡:勾選要簽的、用箭頭調順序;總經理的金額門檻、總經理是誰。 */
export function ExpenseSettingsForm({ initial }: { initial: ExpenseSettingsDto }) {
  const router = useRouter();
  const { notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState(initial.types.map((t) => ({ type: t.type, label: t.label, steps: t.steps, gmThreshold: String(t.gmThreshold) })));
  const [gmUserId, setGmUserId] = useState(initial.gmUserId ?? "");

  function toggle(i: number, kind: ExpenseStepKind) {
    setTypes((prev) =>
      prev.map((t, idx) => (idx !== i ? t : { ...t, steps: t.steps.includes(kind) ? t.steps.filter((k) => k !== kind) : [...t.steps, kind] }))
    );
  }
  function move(i: number, kind: ExpenseStepKind, dir: -1 | 1) {
    setTypes((prev) =>
      prev.map((t, idx) => {
        if (idx !== i) return t;
        const at = t.steps.indexOf(kind);
        const to = at + dir;
        if (at < 0 || to < 0 || to >= t.steps.length) return t;
        const next = [...t.steps];
        [next[at], next[to]] = [next[to], next[at]];
        return { ...t, steps: next };
      })
    );
  }

  async function save() {
    setBusy(true);
    try {
      const result = await saveExpenseSettings({
        types: types.map((t) => ({ type: t.type, steps: t.steps, gmThreshold: Number(t.gmThreshold) })),
        gmUserId: gmUserId || null,
      });
      if (result.error) {
        await notify(result.error, { title: "無法儲存" });
        return;
      }
      await notify("已儲存。之後送出的申請依新的設定簽核;已經送審的申請不受影響。", { title: "簽核設定" });
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "儲存失敗,請稍後再試"), { title: "無法儲存" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-expense-settings>
      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">總經理</h2>
        <select value={gmUserId} onChange={(e) => setGmUserId(e.target.value)} className={`${inputClass} w-64`} data-setting="gm">
          <option value="">(尚未指定)</option>
          {initial.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-neutral-400">沒有指定總經理時,金額超過門檻的申請送不出去。</p>
      </section>

      {types.map((t, i) => (
        <section key={t.type} data-setting-type={t.type} className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">{t.label}</h2>
          <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">要簽的關卡(依序,可用箭頭調整順序):</p>
          <ul className="mb-3 space-y-1">
            {t.steps.map((k, n) => (
              <li key={k} className="flex items-center gap-2 text-sm text-neutral-800 dark:text-neutral-100" data-step-kind={k}>
                <span className="w-5 text-right text-xs text-neutral-400">{n + 1}</span>
                {EXPENSE_STEP_LABELS[k]}
                {k === "GM" && <span className="text-xs text-neutral-400">(超過門檻才簽)</span>}
                <span className="ml-auto flex gap-1">
                  <button type="button" disabled={n === 0} onClick={() => move(i, k, -1)} aria-label="上移" className="rounded p-1 text-neutral-400 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800">
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" disabled={n === t.steps.length - 1} onClick={() => move(i, k, 1)} aria-label="下移" className="rounded p-1 text-neutral-400 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800">
                    <ArrowDown size={13} />
                  </button>
                </span>
              </li>
            ))}
            {t.steps.length === 0 && <li className="text-sm text-neutral-400">不需要簽核(送出就核准)。</li>}
          </ul>
          <div className="mb-3 flex flex-wrap gap-3 text-xs text-neutral-600 dark:text-neutral-300">
            {EXPENSE_STEP_KINDS.map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={t.steps.includes(k)} onChange={() => toggle(i, k)} data-toggle-kind={k} />
                {EXPENSE_STEP_LABELS[k]}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-200">
            總經理金額門檻
            <input
              type="number"
              min={0}
              step={1}
              value={t.gmThreshold}
              onChange={(e) => setTypes((prev) => prev.map((x, idx) => (idx === i ? { ...x, gmThreshold: e.target.value } : x)))}
              className={`${inputClass} w-28 text-right`}
              data-setting="threshold"
            />
            元(申請金額超過才需要總經理簽核)
          </label>
        </section>
      ))}

      <button type="button" disabled={busy} onClick={() => void save()} data-expense-settings-save className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        儲存設定
      </button>
    </div>
  );
}
