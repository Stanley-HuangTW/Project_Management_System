"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { saveExpenseSettings, type ExpenseSettingsDto } from "@/systems/expense/actions/expense";
import { defaultSubjectDefs, defaultStepDefs, MAX_SUBJECTS_PER_TYPE, MAX_SUPERVISOR_LEVEL, SPEND_CATEGORIES, SPEND_CATEGORY_LABELS, stepDefLabel, subjectKey, type SpendCategory, type StepDef, type SubjectDef } from "@/systems/expense/lib/expense";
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

type Lists = Pick<ExpenseSettingsDto, "orgUnits" | "users" | "roles">;

/**
 * 一份簽核流程:一關一列,誰來簽可以選專案角色、組織單位的主管、申請人往上第幾階主管、或指定一個人;
 * 每一關可以自己取名、設「金額超過多少元才需要簽」(不設就是一律要簽);用箭頭調順序、新增、刪除。
 * 預設流程與「不沿用預設」的類別自己的流程都用這個。
 */
function StepListEditor({ steps, onChange, lists }: { steps: StepDef[]; onChange: (next: StepDef[]) => void; lists: Lists }) {
  const orgById = new Map(lists.orgUnits.map((o) => [o.id, o]));
  const userById = new Map(lists.users.map((u) => [u.id, u.name]));
  const patch = (n: number, next: StepDef) => onChange(steps.map((s, k) => (k === n ? next : s)));
  function move(n: number, dir: -1 | 1) {
    const to = n + dir;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    [next[n], next[to]] = [next[to], next[n]];
    onChange(next);
  }
  return (
    <div>
      <ol className="mb-2 space-y-2">
        {steps.map((s, n) => {
          const auto = stepDefLabel(s, {
            orgName: s.kind === "ORG_UNIT" ? orgById.get(s.orgNodeId)?.name : null,
            userName: s.kind === "USER" ? userById.get(s.userId) : null,
          });
          return (
            <li key={n} data-step-kind={s.kind} className="flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2 dark:bg-neutral-800">
              <span className="w-5 shrink-0 text-right text-xs text-neutral-400">{n + 1}</span>
              <select value={s.kind} onChange={(e) => patch(n, withKind(s, e.target.value as StepDef["kind"]))} className={inputClass} data-field="kind" aria-label="誰來簽(種類)">
                {KIND_OPTIONS.map((o) => (
                  <option key={o.kind} value={o.kind}>
                    {o.label}
                  </option>
                ))}
              </select>
              {s.kind === "ROLE" && (
                <select value={s.role} onChange={(e) => patch(n, { ...s, role: e.target.value as typeof s.role })} className={inputClass} data-field="role" aria-label="專案角色">
                  {lists.roles.map((r) => (
                    <option key={r.role} value={r.role}>
                      {r.label}
                    </option>
                  ))}
                </select>
              )}
              {s.kind === "ORG_UNIT" && (
                <select value={s.orgNodeId} onChange={(e) => patch(n, { ...s, orgNodeId: e.target.value })} className={inputClass} data-field="org" aria-label="組織單位">
                  <option value="">(選組織單位)</option>
                  {lists.orgUnits.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                      {o.headName ? `(主管:${o.headName})` : "(還沒有主管)"}
                    </option>
                  ))}
                </select>
              )}
              {s.kind === "SUPERVISOR" && (
                <select value={s.level ?? 1} onChange={(e) => patch(n, { ...s, level: Number(e.target.value) })} className={inputClass} data-field="level" aria-label="第幾階主管">
                  {LEVEL_LABELS.slice(0, MAX_SUPERVISOR_LEVEL).map((label, k) => (
                    <option key={k} value={k + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
              {s.kind === "USER" && (
                <select value={s.userId} onChange={(e) => patch(n, { ...s, userId: e.target.value })} className={inputClass} data-field="user" aria-label="指定人員">
                  <option value="">(選人)</option>
                  {lists.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
              <input
                value={s.label ?? ""}
                onChange={(e) => patch(n, { ...s, label: e.target.value })}
                maxLength={40}
                placeholder={`名稱(預設:${auto})`}
                className={`${inputClass} w-44`}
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
                  onChange={(e) => patch(n, { ...s, amountOver: e.target.value === "" ? null : Number(e.target.value) })}
                  placeholder="不限"
                  className={`${inputClass} w-24 text-right`}
                  data-field="amountOver"
                />
                元才簽
              </label>
              <span className="ml-auto flex gap-1">
                <button type="button" disabled={n === 0} onClick={() => move(n, -1)} aria-label="上移" className="rounded p-1 text-neutral-400 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-700">
                  <ArrowUp size={13} />
                </button>
                <button type="button" disabled={n === steps.length - 1} onClick={() => move(n, 1)} aria-label="下移" className="rounded p-1 text-neutral-400 hover:bg-neutral-200 disabled:opacity-30 dark:hover:bg-neutral-700">
                  <ArrowDown size={13} />
                </button>
                <button type="button" onClick={() => onChange(steps.filter((_, k) => k !== n))} aria-label="刪除這一關" data-step-remove className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                  <X size={13} />
                </button>
              </span>
            </li>
          );
        })}
        {steps.length === 0 && <li className="text-sm text-neutral-400">不需要簽核(送出就核准)。</li>}
      </ol>
      <button
        type="button"
        onClick={() => onChange([...steps, { kind: "ROLE", role: "PMD", label: undefined, amountOver: null }])}
        data-step-add
        className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
      >
        <Plus size={12} /> 新增一關
      </button>
    </div>
  );
}

/**
 * 會計科目:每個科目一列,「會計代碼」(粗體、主要看這個)、「科目名稱」、「備註」(給申請人看的提示)三個欄位,都可以直接改;
 * ✕ 刪除;最下面一列填好按「加入」(或 Enter)新增。申請與核銷明細的科目下拉選單就是這份清單(選項是「代碼 名稱」,選了之後顯示備註提示、
 * 旁邊有欄位寫費用的細部資訊)。改掉或刪掉的科目只是不能再選,已送出的申請上原本的科目不變;還在草稿裡的要重新選。
 */
function SubjectsEditor({ subjects, onChange }: { subjects: SubjectDef[]; onChange: (next: SubjectDef[]) => void }) {
  const [draft, setDraft] = useState<SubjectDef>({ code: "", name: "", note: "" });
  const edit = (i: number, part: "code" | "name" | "note", value: string) => onChange(subjects.map((s, k) => (k === i ? { ...s, [part]: value } : s)));
  const setCategory = (i: number, value: string) => onChange(subjects.map((s, k) => (k === i ? { code: s.code, name: s.name, note: s.note, ...(value ? { category: value as SpendCategory } : {}) } : s)));
  const categorySelect = (value: string, onPick: (v: string) => void, label: string) => (
    <select value={value} onChange={(e) => onPick(e.target.value)} className={`${inputClass} w-32 shrink-0 text-xs`} aria-label={label} data-field="subjectCategory" title="這個科目記進專案預算的哪個類別;「依類別預設」就跟這一類申請的預設一樣">
      <option value="">預算:依類別預設</option>
      {SPEND_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {SPEND_CATEGORY_LABELS[c]}
        </option>
      ))}
    </select>
  );
  function add() {
    const key = subjectKey(draft);
    if (!key) return;
    if (!subjects.some((s) => subjectKey(s) === key) && subjects.length < MAX_SUBJECTS_PER_TYPE) onChange([...subjects, { code: draft.code.trim(), name: draft.name.trim(), note: draft.note.trim(), ...(draft.category ? { category: draft.category } : {}) }]);
    setDraft({ code: "", name: "", note: "" });
  }
  const codeClass = `${inputClass} w-24 shrink-0 font-mono font-semibold`;
  const nameClass = `${inputClass} w-40 shrink-0`;
  const noteClass = `${inputClass} min-w-0 flex-1 text-neutral-500 dark:text-neutral-400`;
  return (
    <div data-subjects-editor>
      <ul className="mb-1.5 space-y-1">
        {subjects.map((s, i) => (
          <li key={i} className="flex items-center gap-1.5" data-subject={subjectKey(s)}>
            <input value={s.code} onChange={(e) => edit(i, "code", e.target.value)} maxLength={12} placeholder="代碼" className={codeClass} aria-label="會計代碼" data-field="subjectCode" />
            <input value={s.name} onChange={(e) => edit(i, "name", e.target.value)} maxLength={27} placeholder="科目名稱" className={nameClass} aria-label="科目名稱" data-field="subjectName" />
            <input value={s.note} onChange={(e) => edit(i, "note", e.target.value)} maxLength={200} placeholder="備註(給申請人看的提示)" className={noteClass} aria-label="備註" data-field="subjectNote" />
            {categorySelect(s.category ?? "", (v) => setCategory(i, v), "預算類別")}
            <button type="button" aria-label={`刪除科目「${subjectKey(s)}」`} onClick={() => onChange(subjects.filter((_, k) => k !== i))} className="shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
              <X size={13} />
            </button>
          </li>
        ))}
        {subjects.length === 0 && <li className="text-xs text-red-500">至少要有一個會計科目</li>}
      </ul>
      <div className="flex items-center gap-1.5">
        <input value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} maxLength={12} placeholder="新增:代碼" className={codeClass} aria-label="新增會計代碼" data-field="newSubjectCode" />
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} maxLength={27} placeholder="科目名稱" className={nameClass} aria-label="新增科目名稱" data-field="newSubjectName" />
        <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} maxLength={200} placeholder="備註" className={noteClass} aria-label="新增備註" data-field="newSubjectNote" />
        {categorySelect(draft.category ?? "", (v) => setDraft({ ...draft, ...(v ? { category: v as SpendCategory } : { category: undefined }) }), "新增預算類別")}
        <button type="button" onClick={add} data-subject-add className="flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
          <Plus size={12} /> 加入
        </button>
      </div>
    </div>
  );
}

/**
 * 簽核設定:上面是「預設簽核流程」(各類別沿用);下面是 A–E 各類別的表格 ——
 * NRE Category / Detail / 會計科目(可新增、刪除)/ 是否沿用預設流程(不沿用才另外編自己的人員與順序)。F 人力費用只列出。
 */
export function ExpenseSettingsForm({ initial }: { initial: ExpenseSettingsDto }) {
  const router = useRouter();
  const { notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [defaultSteps, setDefaultSteps] = useState<StepDef[]>(initial.defaultSteps);
  const [types, setTypes] = useState(initial.types);
  const [spendView, setSpendView] = useState(initial.spendView);
  const lists: Lists = { orgUnits: initial.orgUnits, users: initial.users, roles: initial.roles };

  const patchType = (i: number, p: Partial<(typeof types)[number]>) => setTypes((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...p } : t)));

  function resetDefault() {
    const gm = defaultSteps.find((s) => s.kind === "USER");
    const rd = initial.orgUnits.find((o) => o.name === "研發處");
    setDefaultSteps(defaultStepDefs(gm && gm.kind === "USER" ? gm.userId || null : null, rd?.id ?? null));
  }

  async function save() {
    const problems = (name: string, steps: StepDef[]) => {
      for (const [n, s] of steps.entries()) {
        if (s.kind === "ORG_UNIT" && !s.orgNodeId) return `${name}的第 ${n + 1} 關還沒有選組織單位`;
        if (s.kind === "USER" && !s.userId) return `${name}的第 ${n + 1} 關還沒有選人`;
      }
      return null;
    };
    const defaultProblem = problems("預設簽核流程", defaultSteps);
    if (defaultProblem) return void (await notify(defaultProblem, { title: "無法儲存" }));
    for (const t of types) {
      if (t.subjects.length === 0) return void (await notify(`${t.code} ${t.label}至少要有一個會計科目`, { title: "無法儲存" }));
      if (t.subjects.some((x) => !subjectKey(x))) return void (await notify(`${t.code} ${t.label}有會計科目是空白的,請填代碼或名稱,或把那一列刪掉`, { title: "無法儲存" }));
      if (new Set(t.subjects.map(subjectKey)).size !== t.subjects.length) return void (await notify(`${t.code} ${t.label}有重複的會計科目`, { title: "無法儲存" }));
      const own = t.followDefault ? null : problems(`${t.code} ${t.label}`, t.steps);
      if (own) return void (await notify(own, { title: "無法儲存" }));
    }
    setBusy(true);
    try {
      const result = await saveExpenseSettings({
        spendView,
        defaultSteps,
        types: types.map((t) => ({ type: t.type, followDefault: t.followDefault, steps: t.steps, subjects: t.subjects })),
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
      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-setting-default>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">預設簽核流程</h2>
          <button
            type="button"
            onClick={resetDefault}
            className="flex items-center gap-1 text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400"
            title="改回內建的四關:PMD → Project Leader → 研發處主管 → 總經理(指定人員)"
          >
            <RotateCcw size={12} /> 還原內建預設
          </button>
        </div>
        <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">下面各類別勾「沿用預設」的,都照這個流程依序簽核(一關簽完才輪到下一關,任何一關退回整張就退回)。改這裡,所有沿用的類別一起跟著改。</p>
        <StepListEditor steps={defaultSteps} onChange={setDefaultSteps} lists={lists} />
      </section>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table className="w-full min-w-[1250px] text-sm" data-setting-table>
          <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              <th className="w-56 px-3 py-2 text-left font-medium">NRE Category</th>
              <th className="w-48 px-3 py-2 text-left font-medium">Detail</th>
              <th className="px-3 py-2 text-left font-medium">會計科目</th>
              <th className="w-40 px-3 py-2 text-left font-medium">簽核流程</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
            {types.map((t, i) => (
              <Fragment key={t.type}>
                <tr data-setting-type={t.type} className="align-top">
                  <td className="px-3 py-3 font-medium text-neutral-900 dark:text-neutral-100">
                    <span className="mr-1.5 inline-block rounded bg-blue-100 px-1.5 text-xs text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">{t.code}</span>
                    {t.label}
                  </td>
                  <td className="px-3 py-3 text-xs text-neutral-600 dark:text-neutral-300">{t.detail}</td>
                  <td className="px-3 py-3">
                    <SubjectsEditor subjects={t.subjects} onChange={(next) => patchType(i, { subjects: next })} />
                    <button type="button" onClick={() => patchType(i, { subjects: defaultSubjectDefs(t.type) })} data-subjects-reset className="mt-1.5 flex items-center gap-1 text-[11px] text-neutral-500 hover:text-blue-600 dark:text-neutral-400" title="改回預設的會計科目(含備註)">
                      <RotateCcw size={11} /> 還原預設科目
                    </button>
                  </td>
                  <td className="px-3 py-3">
                    <label className="flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-200">
                      <input type="checkbox" checked={t.followDefault} onChange={(e) => patchType(i, { followDefault: e.target.checked })} data-field="followDefault" />
                      沿用預設流程
                    </label>
                    {!t.followDefault && <span className="mt-1 block text-[11px] text-amber-700 dark:text-amber-400">自己的流程(見下方)</span>}
                  </td>
                </tr>
                {!t.followDefault && (
                  <tr data-setting-own-flow={t.type} className="bg-neutral-50/60 dark:bg-neutral-800/30">
                    <td colSpan={4} className="px-3 py-3">
                      <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                        {t.code} {t.label} 自己的簽核人員與順序:
                      </p>
                      <StepListEditor steps={t.steps} onChange={(next) => patchType(i, { steps: next })} lists={lists} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            <tr data-setting-type="MANPOWER" className="align-top bg-neutral-50/60 text-neutral-400 dark:bg-neutral-800/30">
              <td className="px-3 py-3 font-medium">
                <span className="mr-1.5 inline-block rounded bg-neutral-200 px-1.5 text-xs text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">{initial.manpower.code}</span>
                {initial.manpower.label}
              </td>
              <td className="px-3 py-3 text-xs">{initial.manpower.detail}</td>
              <td className="px-3 py-3 text-xs">—</td>
              <td className="px-3 py-3 text-xs">—</td>
            </tr>
          </tbody>
        </table>
      </div>

      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-setting-spend-view>
        <h2 className="mb-1 text-sm font-semibold text-neutral-800 dark:text-neutral-100">專案花費誰看得到</h2>
        <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
          「專案花費」總覽(各專案的核准預算、已核准・尚未發生、已發生、剩餘)。**管理者與總經理**(預設簽核流程最後一個指定人員)看得到全部專案;下面可以再指定:
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="mb-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">專案角色(看自己擔任角色的專案)</p>
            <ul className="space-y-1">
              {initial.roles.map((r) => (
                <li key={r.role}>
                  <label className="flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-200">
                    <input
                      type="checkbox"
                      checked={spendView.roles.includes(r.role)}
                      onChange={(e) => setSpendView((v) => ({ ...v, roles: e.target.checked ? [...v.roles, r.role] : v.roles.filter((x) => x !== r.role) }))}
                      data-spend-role={r.role}
                    />
                    {r.label}
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">組織單位主管(看全部專案,含可代簽的副主管)</p>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {initial.orgUnits.map((o) => (
                <li key={o.id}>
                  <label className="flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-200">
                    <input
                      type="checkbox"
                      checked={spendView.orgIds.includes(o.id)}
                      onChange={(e) => setSpendView((v) => ({ ...v, orgIds: e.target.checked ? [...v.orgIds, o.id] : v.orgIds.filter((x) => x !== o.id) }))}
                      data-spend-org={o.id}
                    />
                    {o.name}
                    <span className="text-neutral-400">{o.headName ? `(主管:${o.headName})` : "(還沒有主管)"}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">指定的人(看全部專案)</p>
            <ul className="mb-1.5 flex flex-wrap gap-1.5">
              {spendView.userIds.map((id) => (
                <li key={id} className="flex items-center gap-1 rounded-full bg-neutral-100 py-0.5 pl-2.5 pr-1 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200" data-spend-user={id}>
                  {initial.users.find((u) => u.id === id)?.name ?? "(已刪除的帳號)"}
                  <button type="button" aria-label="移除" onClick={() => setSpendView((v) => ({ ...v, userIds: v.userIds.filter((x) => x !== id) }))} className="rounded-full p-0.5 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                    <X size={11} />
                  </button>
                </li>
              ))}
              {spendView.userIds.length === 0 && <li className="text-xs text-neutral-400">還沒有指定</li>}
            </ul>
            <select
              value=""
              onChange={(e) => e.target.value && setSpendView((v) => (v.userIds.includes(e.target.value) ? v : { ...v, userIds: [...v.userIds, e.target.value] }))}
              className={`${inputClass} w-44`}
              aria-label="加入有權限的人"
              data-field="spendUser"
            >
              <option value="">(加入一個人)</option>
              {initial.users
                .filter((u) => !spendView.userIds.includes(u.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </section>

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        專案角色是這個專案(申請上選了階段就是那個階段)「分組角色設定」裡掛了那個角色的人;組織單位是它的主管,加上組織架構圖上勾了「可代簽」的副主管(任何一位簽了就算);申請人自己就是那一關、或申請人沒有那一階主管的,那一關自動略過。會計科目刪掉只是不能再選,已送出的申請上原本的科目不受影響。
      </p>

      <button type="button" disabled={busy} onClick={() => void save()} data-expense-settings-save className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        儲存設定
      </button>
    </div>
  );
}
