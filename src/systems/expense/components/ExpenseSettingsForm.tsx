"use client";

import { useRef, useState } from "react";
import { UserSelect } from "@/components/ui/UserSelect";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { saveExpenseSettings, type ExpenseSettingsDto } from "@/systems/expense/actions/expense";
import { defaultSubjectDefs, defaultStepDefs, MAX_SUPERVISOR_LEVEL, stepDefLabel, type StepDef } from "@/systems/expense/lib/expense";
import { ExpenseCategoryEditor, invalidClass } from "@/systems/expense/components/ExpenseCategoryEditor";
import { buildTypeRows, fieldKey, findTaxonomyProblems, forgetSubs, markSubSaved, planSubItemOps, toSubjectDefs, type TaxonomyProblem, type TypeRows } from "@/systems/expense/lib/expenseTaxonomy";
import { deleteNreSubItem, saveNreSubItem } from "@/lib/actions/nreSubItems";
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

const stepKey = (scope: string, n: number) => `${scope}:step:${n}`;

/** 一份簽核流程裡還沒選組織單位 / 人的關卡。 */
function stepProblems(scope: string, scopeLabel: string, steps: StepDef[]): TaxonomyProblem[] {
  return steps.flatMap((s, n) => {
    const what = s.kind === "ORG_UNIT" && !s.orgNodeId ? "組織單位" : s.kind === "USER" && !s.userId ? "人" : null;
    return what ? [{ targets: [stepKey(scope, n)], message: `${scopeLabel} › 第 ${n + 1} 關:還沒有選${what}` }] : [];
  });
}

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
function StepListEditor({ steps, onChange, lists, scope, invalid }: { steps: StepDef[]; onChange: (next: StepDef[]) => void; lists: Lists; scope: string; invalid: ReadonlySet<string> }) {
  const field = (n: number) => {
    const key = stepKey(scope, n);
    return { className: `${inputClass} ${invalid.has(key) ? invalidClass : ""}`, "data-field-key": key, "aria-invalid": invalid.has(key) || undefined };
  };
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
                <select value={s.orgNodeId} onChange={(e) => patch(n, { ...s, orgNodeId: e.target.value })} {...field(n)} data-field="org" aria-label="組織單位">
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
                <span data-field="user" data-field-key={stepKey(scope, n)} aria-invalid={invalid.has(stepKey(scope, n)) || undefined}>
                  <UserSelect
                    users={lists.users}
                    value={s.userId}
                    onChange={(userId) => patch(n, { ...s, userId })}
                    placeholder="(選人)"
                    aria-label="指定人員"
                    className={`${field(n).className} w-44`}
                  />
                </span>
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

/** 寄信通知:費用申請自己的開關,加上專案管理系統寄信設定的現況(寄信沿用那邊,這裡不另外設定信箱)。 */
function MailSettingCard({ checked, onChange, mail }: { checked: boolean; onChange: (v: boolean) => void; mail: ExpenseSettingsDto["mail"] }) {
  const blocked = [
    !mail.enabled && "系統設定的「啟用 Email 通知」沒有開",
    !mail.approvalType && "系統設定的通知類型「簽核」被關掉了",
    !mail.smtp && "伺服器還沒有設定寄件信箱(SMTP)",
  ].filter(Boolean);
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-setting-mail>
      <h2 className="mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">寄信通知</h2>
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-neutral-800 dark:text-neutral-100">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-setting-sign-email />
        「待我簽核」有新項目時,寄 Email 通知簽核人
      </label>
      <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
        寄件信箱與規則跟專案管理系統相同:系統設定的 Email 通知總開關、「簽核」通知類型,以及每個人自己的通知偏好。關掉這裡只停費用申請的「等你簽核」信;站內通知照發,申請人收到的簽核結果信不受影響。
      </p>
      {checked && blocked.length > 0 && (
        <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-setting-mail-blocked>
          目前不會寄出任何信:{blocked.join(";")}。
          <Link href="/settings" className="ml-1 underline">
            到系統設定
          </Link>
        </p>
      )}
    </section>
  );
}

/**
 * 簽核設定:上面是「預設簽核流程」(各類別沿用);下面是 A–E 各類別的表格 ——
 * NRE Category / Detail / 會計科目(可新增、刪除)/ 是否沿用預設流程(不沿用才另外編自己的人員與順序)。I06 人力費用只列出。
 */
export function ExpenseSettingsForm({ initial }: { initial: ExpenseSettingsDto }) {
  const router = useRouter();
  const { notify } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [defaultSteps, setDefaultSteps] = useState<StepDef[]>(initial.defaultSteps);
  const [types, setTypes] = useState(initial.types);
  // 每個 NRE 大項的「會計科目 → 子項」樹(畫面上編輯,按「儲存設定」才一起存)。
  const [taxonomy, setTaxonomy] = useState<Record<string, TypeRows>>(() =>
    Object.fromEntries(initial.types.map((t) => [t.type, buildTypeRows(t.subjects, initial.subItems.filter((i) => i.type === t.type))]))
  );
  const [spendView, setSpendView] = useState(initial.spendView);
  const [signEmail, setSignEmail] = useState(initial.signEmail);
  // 資料庫裡目前有哪些子項:每存成功一筆就更新,同一頁再存一次才比得對(initial 是打開頁面當下的)。
  const known = useRef(initial.subItems);
  const [attempted, setAttempted] = useState(false);
  /** 伺服器退回的問題;value 是退回時那一格的內容,改過就不再標示。 */
  const [rejected, setRejected] = useState<(TaxonomyProblem & { type?: string; uid?: string; value?: string })[]>([]);

  const subName = (type: string, uid: string) => [...(taxonomy[type]?.subjects.flatMap((s) => s.subs) ?? []), ...(taxonomy[type]?.orphans ?? [])].find((s) => s.uid === uid)?.name.trim();
  const checkProblems = (): TaxonomyProblem[] => [
    ...stepProblems("default", "預設簽核流程", defaultSteps),
    ...types.flatMap((t) => [...findTaxonomyProblems(t.type, `${t.code} ${t.label}`, taxonomy[t.type]), ...(t.followDefault ? [] : stepProblems(t.type, `${t.code} ${t.label}`, t.steps))]),
  ];
  const problems = attempted ? [...checkProblems(), ...rejected.filter((p) => !p.uid || subName(p.type!, p.uid) === p.value)] : [];
  const invalid = new Set(problems.flatMap((p) => p.targets));

  /** 捲到第一個有問題的欄位並選到它。等對話框關掉、焦點回到按鈕之後再做。 */
  const jumpTo = (key: string) =>
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-field-key="${CSS.escape(key)}"]`);
      el?.scrollIntoView({ block: "center" });
      // 選人的欄位外面包了一層,焦點要放在裡面的按鈕上。
      (el?.querySelector("button") ?? el)?.focus({ preventScroll: true });
    }, 50);
  const lists: Lists = { orgUnits: initial.orgUnits, users: initial.users, roles: initial.roles };

  const patchType = (i: number, p: Partial<(typeof types)[number]>) => setTypes((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...p } : t)));

  function resetDefault() {
    const gm = defaultSteps.find((s) => s.kind === "USER");
    const rd = initial.orgUnits.find((o) => o.name === "研發處");
    setDefaultSteps(defaultStepDefs(gm && gm.kind === "USER" ? gm.userId || null : null, rd?.id ?? null));
  }

  async function save() {
    setRejected([]);
    setAttempted(true);
    const found = checkProblems();
    if (found.length > 0) {
      await notify(`有 ${found.length} 個地方要修正,欄位已用紅框標示,清單在「儲存設定」按鈕上方。\n${found.slice(0, 5).map((p) => `・${p.message}`).join("\n")}${found.length > 5 ? "\n…" : ""}`, { title: "無法儲存" });
      jumpTo(found[0].targets[0]);
      return;
    }
    setBusy(true);
    try {
      const result = await saveExpenseSettings({
        spendView,
        signEmail,
        defaultSteps,
        types: types.map((t) => ({ type: t.type, label: t.label, detail: t.detail, followDefault: t.followDefault, steps: t.steps, subjects: toSubjectDefs(taxonomy[t.type].subjects) })),
      });
      if (result.error) {
        setRejected([{ targets: [], message: result.error }]);
        await notify(result.error, { title: "無法儲存" });
        return;
      }
      // 科目存好之後再存子項(子項掛的科目要在剛存好的清單裡):先刪除,再修改,最後新增;有失敗的一起回報並標示。
      const failures: (TaxonomyProblem & { type: string; uid?: string; value?: string })[] = [];
      for (const t of types) {
        const ops = planSubItemOps(taxonomy[t.type], known.current.filter((i) => i.type === t.type));
        const gone = new Set<string>();
        for (const id of ops.deletes) {
          const r = await deleteNreSubItem(id).catch((e) => ({ error: actionErrorMessage(e, "刪除失敗") }));
          if (r.error) failures.push({ type: t.type, targets: [], message: `${t.code} 刪除子項:${r.error}` });
          else gone.add(id);
        }
        known.current = known.current.filter((i) => !gone.has(i.id));
        setTaxonomy((prev) => ({ ...prev, [t.type]: forgetSubs(prev[t.type], gone) }));
        for (const u of [...ops.upserts].sort((x, y) => Number(!x.id) - Number(!y.id))) {
          const r: { error?: string; id?: string } = await saveNreSubItem({ id: u.id, type: t.type, subject: u.subject, name: u.name }).catch((e) => ({ error: actionErrorMessage(e, "儲存失敗") }));
          if (r.error || !r.id) {
            failures.push({ type: t.type, uid: u.uid, value: u.name, targets: [fieldKey(t.type, u.uid, "sub")], message: `${t.code} › ${u.subject || "不指定科目"} › 子項「${u.name}」:${r.error ?? "儲存失敗"}` });
            continue;
          }
          const id = r.id;
          known.current = [...known.current.filter((i) => i.id !== id), { id, type: t.type, name: u.name, subject: u.subject }];
          setTaxonomy((prev) => ({ ...prev, [t.type]: markSubSaved(prev[t.type], u.uid, id, u.subject, u.name) }));
        }
      }
      router.refresh();
      if (failures.length > 0) {
        setRejected(failures);
        await notify(`設定已儲存,但有 ${failures.length} 個子項沒存成功,欄位已用紅框標示:\n${failures.map((f) => `・${f.message}`).join("\n")}`, { title: "部分沒存成功" });
        if (failures[0].targets[0]) jumpTo(failures[0].targets[0]);
        return;
      }
      setAttempted(false);
      await notify("已儲存。之後送出的申請依新的設定簽核;已經送審的申請不受影響。", { title: "簽核設定" });
    } catch (err) {
      const message = actionErrorMessage(err, "儲存失敗,請稍後再試");
      setRejected([{ targets: [], message }]);
      await notify(message, { title: "無法儲存" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-expense-settings>
      <MailSettingCard checked={signEmail} onChange={setSignEmail} mail={initial.mail} />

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
        <StepListEditor steps={defaultSteps} onChange={setDefaultSteps} lists={lists} scope="default" invalid={invalid} />
      </section>

      {types.map((t, i) => (
        <ExpenseCategoryEditor
          key={t.type}
          scope={t.type}
          invalid={invalid}
          code={t.code}
          label={t.label}
          detail={t.detail}
          defaultLabel={t.defaultLabel}
          defaultDetail={t.defaultDetail}
          onLabel={(v) => patchType(i, { label: v })}
          onDetail={(v) => patchType(i, { detail: v })}
          rows={taxonomy[t.type]}
          onChange={(next) => setTaxonomy((prev) => ({ ...prev, [t.type]: next }))}
          followDefault={t.followDefault}
          onFollowDefault={(v) => patchType(i, { followDefault: v })}
          flowEditor={
            <>
              <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                {t.code} {t.label} 自己的簽核人員與順序:
              </p>
              <StepListEditor steps={t.steps} onChange={(next) => patchType(i, { steps: next })} lists={lists} scope={t.type} invalid={invalid} />
            </>
          }
          onResetSubjects={() => setTaxonomy((prev) => ({ ...prev, [t.type]: { ...prev[t.type], subjects: buildTypeRows(defaultSubjectDefs(t.type), []).subjects, orphans: [...prev[t.type].orphans, ...prev[t.type].subjects.flatMap((x) => x.subs.map((y) => ({ ...y, moved: true })))] } }))}
        />
      ))}
      <section className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800/30" data-setting-type="MANPOWER">
        <p className="text-sm font-medium">
          <span className="mr-1.5 inline-block rounded bg-neutral-200 px-1.5 text-xs text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">{initial.manpower.code}</span>
          {initial.manpower.label}
        </p>
        <p className="mt-0.5 text-xs">{initial.manpower.detail}</p>
      </section>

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
            <span data-field="spendUser">
              <UserSelect
                users={initial.users.filter((u) => !spendView.userIds.includes(u.id))}
                value=""
                onChange={(id) => setSpendView((v) => (v.userIds.includes(id) ? v : { ...v, userIds: [...v.userIds, id] }))}
                placeholder="(加入一個人)"
                aria-label="加入有權限的人"
                className={`${inputClass} w-44`}
              />
            </span>
          </div>
        </div>
      </section>

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        專案角色是這個專案(申請上選了階段就是那個階段)「分組角色設定」裡掛了那個角色的人;組織單位是它的主管,加上組織架構圖上勾了「可代簽」的副主管(任何一位簽了就算);申請人自己就是那一關、或申請人沒有那一階主管的,那一關自動略過。會計科目刪掉只是不能再選,已送出的申請上原本的科目不受影響。
      </p>

      {problems.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200" data-setting-problems>
          <p className="mb-1 font-semibold">還有 {problems.length} 個地方要修正(點一下跳到欄位)</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            {problems.map((p, n) => (
              <li key={n}>
                {p.targets.length > 0 ? (
                  <button type="button" onClick={() => jumpTo(p.targets[0])} className="text-left underline decoration-dotted hover:decoration-solid">
                    {p.message}
                  </button>
                ) : (
                  p.message
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      <button type="button" disabled={busy} onClick={() => void save()} data-expense-settings-save className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
        儲存設定
      </button>
    </div>
  );
}
