"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { saveExpenseSettings, type ExpenseSettingsDto } from "@/systems/expense/actions/expense";
import { DEFAULT_SUBJECTS, defaultStepDefs, MAX_SUBJECTS_PER_TYPE, MAX_SUPERVISOR_LEVEL, stepDefLabel, type StepDef } from "@/systems/expense/lib/expense";
import { actionErrorMessage } from "@/shared/lib/userError";

const inputClass =
  "rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

const KIND_OPTIONS: { kind: StepDef["kind"]; label: string }[] = [
  { kind: "ROLE", label: "專案角色" },
  { kind: "ORG_UNIT", label: "組織單位主管" },
  { kind: "SUPERVISOR", label: "申請人的主管" },
  { kind: "USER", label: "指定人員" },
];
const LEVEL_LABELS = ["直屬主管(第 1 階)", "二階主管", "三階主管", "四階主管", "五階主管"];

/** 換關卡種類:名稱與金額門檻保留,其餘用那一種的預設。 */
function withKind(old: StepDef, kind: StepDef["kind"]): StepDef {
  const common = { label: old.label, amountOver: old.amountOver ?? null };
  if (kind === "ROLE") return { kind, role: "PMD", ...common };
  if (kind === "ORG_UNIT") return { kind, orgNodeId: "", ...common };
  if (kind === "SUPERVISOR") return { kind, level: 1, ...common };
  return { kind, userId: "", ...common };
}

/**
 * 每一種申請的簽核關卡:一關一列,誰來簽可以選專案角色、組織單位的主管、申請人往上第幾階主管、或指定一個人;
 * 每一關可以自己取名、設「金額超過多少元才需要簽」(不設就是一律要簽);用箭頭調順序、新增、刪除。
 */
export function ExpenseSettingsForm({ initial }: { initial: ExpenseSettingsDto }) {
  const router = useRouter();
  const { notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [types, setTypes] = useState(initial.types.map((t) => ({ type: t.type, label: t.label, steps: t.steps, subjects: t.subjects })));
  // 每一類「新增會計科目」輸入框裡正在打的字。
  const [newSubject, setNewSubject] = useState<Record<string, string>>({});
  const orgById = new Map(initial.orgUnits.map((o) => [o.id, o]));
  const userById = new Map(initial.users.map((u) => [u.id, u.name]));

  function update(i: number, fn: (steps: StepDef[]) => StepDef[]) {
    setTypes((prev) => prev.map((t, idx) => (idx === i ? { ...t, steps: fn(t.steps) } : t)));
  }
  const patch = (i: number, n: number, next: StepDef) => update(i, (steps) => steps.map((s, k) => (k === n ? next : s)));
  function move(i: number, n: number, dir: -1 | 1) {
    update(i, (steps) => {
      const to = n + dir;
      if (to < 0 || to >= steps.length) return steps;
      const next = [...steps];
      [next[n], next[to]] = [next[to], next[n]];
      return next;
    });
  }

  const setSubjects = (i: number, fn: (subjects: string[]) => string[]) => setTypes((prev) => prev.map((t, idx) => (idx === i ? { ...t, subjects: fn(t.subjects) } : t)));
  function addSubject(i: number) {
    const name = (newSubject[types[i].type] ?? "").trim().slice(0, 40);
    if (!name) return;
    setSubjects(i, (subjects) => (subjects.includes(name) || subjects.length >= MAX_SUBJECTS_PER_TYPE ? subjects : [...subjects, name]));
    setNewSubject((prev) => ({ ...prev, [types[i].type]: "" }));
  }

  async function save() {
    for (const t of types) {
      if (t.subjects.length === 0) return void (await notify(`${t.label}至少要有一個會計科目`, { title: "無法儲存" }));
      for (const [n, s] of t.steps.entries()) {
        if (s.kind === "ORG_UNIT" && !s.orgNodeId) return void (await notify(`${t.label}的第 ${n + 1} 關還沒有選組織單位`, { title: "無法儲存" }));
        if (s.kind === "USER" && !s.userId) return void (await notify(`${t.label}的第 ${n + 1} 關還沒有選人`, { title: "無法儲存" }));
      }
    }
    setBusy(true);
    try {
      const result = await saveExpenseSettings({ types: types.map((t) => ({ type: t.type, steps: t.steps, subjects: t.subjects })) });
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
      {types.map((t, i) => (
        <section key={t.type} data-setting-type={t.type} className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">{t.label}</h2>
            <button
              type="button"
              onClick={() => update(i, () => defaultStepDefs(null))}
              className="flex items-center gap-1 text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400"
              title="改回預設的四關:PMD → Project Leader → 直屬主管 → 總經理(要再選總經理是誰)"
            >
              <RotateCcw size={12} /> 還原預設
            </button>
          </div>
          <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">要簽的關卡(依序,一關簽完才輪到下一關;任何一關退回整張就退回):</p>
          <ol className="mb-3 space-y-2">
            {t.steps.map((s, n) => {
              const auto = stepDefLabel(s, {
                orgName: s.kind === "ORG_UNIT" ? orgById.get(s.orgNodeId)?.name : null,
                userName: s.kind === "USER" ? userById.get(s.userId) : null,
              });
              return (
                <li key={n} data-step-kind={s.kind} className="flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2 dark:bg-neutral-800">
                  <span className="w-5 shrink-0 text-right text-xs text-neutral-400">{n + 1}</span>
                  <select value={s.kind} onChange={(e) => patch(i, n, withKind(s, e.target.value as StepDef["kind"]))} className={inputClass} data-field="kind" aria-label="誰來簽(種類)">
                    {KIND_OPTIONS.map((o) => (
                      <option key={o.kind} value={o.kind}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {s.kind === "ROLE" && (
                    <select value={s.role} onChange={(e) => patch(i, n, { ...s, role: e.target.value as typeof s.role })} className={inputClass} data-field="role" aria-label="專案角色">
                      {initial.roles.map((r) => (
                        <option key={r.role} value={r.role}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {s.kind === "ORG_UNIT" && (
                    <select value={s.orgNodeId} onChange={(e) => patch(i, n, { ...s, orgNodeId: e.target.value })} className={inputClass} data-field="org" aria-label="組織單位">
                      <option value="">(選組織單位)</option>
                      {initial.orgUnits.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                          {o.headName ? `(主管:${o.headName})` : "(還沒有主管)"}
                        </option>
                      ))}
                    </select>
                  )}
                  {s.kind === "SUPERVISOR" && (
                    <select value={s.level ?? 1} onChange={(e) => patch(i, n, { ...s, level: Number(e.target.value) })} className={inputClass} data-field="level" aria-label="第幾階主管">
                      {LEVEL_LABELS.slice(0, MAX_SUPERVISOR_LEVEL).map((label, k) => (
                        <option key={k} value={k + 1}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                  {s.kind === "USER" && (
                    <select value={s.userId} onChange={(e) => patch(i, n, { ...s, userId: e.target.value })} className={inputClass} data-field="user" aria-label="指定人員">
                      <option value="">(選人)</option>
                      {initial.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    value={s.label ?? ""}
                    onChange={(e) => patch(i, n, { ...s, label: e.target.value })}
                    maxLength={40}
                    placeholder={`名稱(預設:${auto})`}
                    className={`${inputClass} w-52`}
                    data-field="label"
                    aria-label="這一關的名稱"
                  />
                  <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
                    金額超過
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={s.amountOver ?? ""}
                      onChange={(e) => patch(i, n, { ...s, amountOver: e.target.value === "" ? null : Number(e.target.value) })}
                      placeholder="不限"
                      className={`${inputClass} w-24 text-right`}
                      data-field="amountOver"
                    />
                    元才簽
                  </label>
                  <span className="ml-auto flex gap-1">
                    <button type="button" disabled={n === 0} onClick={() => move(i, n, -1)} aria-label="上移" className="rounded p-1 text-neutral-400 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-700">
                      <ArrowUp size={13} />
                    </button>
                    <button type="button" disabled={n === t.steps.length - 1} onClick={() => move(i, n, 1)} aria-label="下移" className="rounded p-1 text-neutral-400 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-700">
                      <ArrowDown size={13} />
                    </button>
                    <button type="button" onClick={() => update(i, (steps) => steps.filter((_, k) => k !== n))} aria-label="刪除這一關" data-step-remove className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                      <X size={13} />
                    </button>
                  </span>
                </li>
              );
            })}
            {t.steps.length === 0 && <li className="text-sm text-neutral-400">不需要簽核(送出就核准)。</li>}
          </ol>
          <button
            type="button"
            onClick={() => update(i, (steps) => [...steps, { kind: "ROLE", role: "PMD", label: undefined, amountOver: null }])}
            data-step-add
            className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Plus size={12} /> 新增一關
          </button>

          <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-neutral-700" data-setting-subjects={t.type}>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-xs text-neutral-500 dark:text-neutral-400">會計科目(申請與核銷明細的下拉選單,對應公司 ERP 的科目;可以列多個):</p>
              <button type="button" onClick={() => setSubjects(i, () => [...DEFAULT_SUBJECTS[t.type]])} className="flex items-center gap-1 text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400" title="改回預設的科目清單">
                <RotateCcw size={12} /> 還原預設
              </button>
            </div>
            <ul className="mb-2 flex flex-wrap gap-1.5">
              {t.subjects.map((name) => (
                <li key={name} className="flex items-center gap-1 rounded-full bg-neutral-100 py-0.5 pl-2.5 pr-1 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200" data-subject={name}>
                  {name}
                  <button type="button" aria-label={`刪除科目「${name}」`} onClick={() => setSubjects(i, (subjects) => subjects.filter((x) => x !== name))} className="rounded-full p-0.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                    <X size={11} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <input
                value={newSubject[t.type] ?? ""}
                onChange={(e) => setNewSubject((prev) => ({ ...prev, [t.type]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSubject(i);
                  }
                }}
                maxLength={40}
                placeholder="新增科目,例如:交通"
                className={`${inputClass} w-52`}
                data-field="newSubject"
              />
              <button type="button" onClick={() => addSubject(i)} data-subject-add className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
                <Plus size={12} /> 加入
              </button>
            </div>
            <p className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">刪掉的科目只是不能再選;已送出的申請上原本的科目不受影響。</p>
          </div>
        </section>
      ))}

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        專案角色是這個專案(申請上選了階段就是那個階段)「分組角色設定」裡掛了那個角色的人;組織單位是它的主管,加上組織架構圖上勾了「可代簽」的副主管(任何一位簽了就算);申請人自己就是那一關、或申請人沒有那一階主管的,那一關自動略過。
      </p>

      <button type="button" disabled={busy} onClick={() => void save()} data-expense-settings-save className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        儲存設定
      </button>
    </div>
  );
}
