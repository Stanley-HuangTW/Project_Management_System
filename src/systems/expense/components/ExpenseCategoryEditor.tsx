"use client";

import { useState, type ReactNode } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { MAX_SUBJECTS_PER_TYPE, SPEND_CATEGORIES, SPEND_CATEGORY_LABELS, subjectKey, type SpendCategory } from "@/systems/expense/lib/expense";
import { fieldKey, type SubjectRow, type SubRow, type TypeRows } from "@/systems/expense/lib/expenseTaxonomy";

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 有問題的欄位:紅框 + 淡紅底。 */
export const invalidClass = "!border-red-500 !bg-red-50 ring-1 ring-red-500 dark:!bg-red-950/30";

let seq = 0;
const newUid = () => `n${Date.now().toString(36)}${++seq}`;

/**
 * 一個 NRE 大項(A–E)的編輯區,像 Excel 表格一樣三階:大項(標題列)→ 會計科目(會計代碼 | 會計名稱 | 備註 | 預算類別)→ 子項(項目名稱)。
 * 每一階都能直接改、新增、刪除:科目一列(它底下的子項在右邊一格一個、最後一格新增);最下面一列新增科目;
 * 沒掛在任何科目底下的子項放在「不指定科目」(申請時只有還沒選會計科目才選得到)。刪掉科目,它底下的子項移到「不指定科目」。
 * 大項標題列右邊是這一類的簽核流程:預設沿用「預設簽核流程」,取消勾選才自己編人員與順序(編輯器放在下面)。
 */
export function ExpenseCategoryEditor({
  code,
  label,
  detail,
  defaultLabel,
  defaultDetail,
  onLabel,
  onDetail,
  rows,
  onChange,
  followDefault,
  onFollowDefault,
  flowEditor,
  onResetSubjects,
  scope,
  invalid,
}: {
  /** 申請類型,用來組欄位代號。 */
  scope: string;
  /** 要標示成有問題的欄位代號。 */
  invalid: ReadonlySet<string>;
  code: string;
  label: string;
  detail: string;
  /** 內建的名稱與說明(輸入框清空就用它)。 */
  defaultLabel: string;
  defaultDetail: string;
  onLabel: (v: string) => void;
  onDetail: (v: string) => void;
  rows: TypeRows;
  onChange: (next: TypeRows) => void;
  followDefault: boolean;
  onFollowDefault: (v: boolean) => void;
  flowEditor: ReactNode;
  onResetSubjects: () => void;
}) {
  const [draft, setDraft] = useState({ code: "", name: "", note: "", category: "" as SpendCategory | "" });
  const [subDrafts, setSubDrafts] = useState<Record<string, string>>({});

  const patchSubject = (uid: string, p: Partial<SubjectRow>) => onChange({ ...rows, subjects: rows.subjects.map((s) => (s.uid === uid ? { ...s, ...p } : s)) });
  const patchSub = (subjectUid: string, subUid: string, name: string) =>
    onChange({ ...rows, subjects: rows.subjects.map((s) => (s.uid === subjectUid ? { ...s, subs: s.subs.map((x) => (x.uid === subUid ? { ...x, name } : x)) } : s)) });
  const removeSub = (subjectUid: string, subUid: string) =>
    onChange({ ...rows, subjects: rows.subjects.map((s) => (s.uid === subjectUid ? { ...s, subs: s.subs.filter((x) => x.uid !== subUid) } : s)) });
  const addSub = (subjectUid: string) => {
    const name = (subDrafts[subjectUid] ?? "").trim();
    if (!name) return;
    onChange({ ...rows, subjects: rows.subjects.map((s) => (s.uid === subjectUid ? { ...s, subs: [...s.subs, { uid: newUid(), name }] } : s)) });
    setSubDrafts((d) => ({ ...d, [subjectUid]: "" }));
  };
  const removeSubject = (uid: string) => {
    const gone = rows.subjects.find((s) => s.uid === uid);
    if (!gone) return;
    // 科目刪掉,底下的子項移到「不指定科目」。
    onChange({ subjects: rows.subjects.filter((s) => s.uid !== uid), orphans: [...rows.orphans, ...gone.subs.map((x) => ({ ...x, moved: true }))] });
  };
  const addSubject = () => {
    const def = { code: draft.code.trim(), name: draft.name.trim(), note: draft.note.trim() };
    if (!subjectKey(def)) return;
    if (!rows.subjects.some((s) => subjectKey(s) === subjectKey(def)) && rows.subjects.length < MAX_SUBJECTS_PER_TYPE) {
      onChange({ ...rows, subjects: [...rows.subjects, { ...def, ...(draft.category ? { category: draft.category } : {}), uid: newUid(), subs: [] }] });
    }
    setDraft({ code: "", name: "", note: "", category: "" });
  };
  const patchOrphan = (uid: string, name: string) => onChange({ ...rows, orphans: rows.orphans.map((x) => (x.uid === uid ? { ...x, name } : x)) });
  const removeOrphan = (uid: string) => onChange({ ...rows, orphans: rows.orphans.filter((x) => x.uid !== uid) });
  const addOrphan = () => {
    const name = (subDrafts.__orphan ?? "").trim();
    if (!name) return;
    onChange({ ...rows, orphans: [...rows.orphans, { uid: newUid(), name }] });
    setSubDrafts((d) => ({ ...d, __orphan: "" }));
  };

  /** 一個欄位的 class 與定位屬性;有問題就標紅,錯誤清單點了可以跳到它。 */
  const field = (key: string, extra = "") => ({
    className: `${inputClass} ${extra} ${invalid.has(key) ? invalidClass : ""}`,
    "data-field-key": key,
    "aria-invalid": invalid.has(key) || undefined,
  });

  const th = "px-2 py-1.5 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400";
  const catSelect = (value: string, onPick: (v: string) => void, aria: string) => (
    <select value={value} onChange={(e) => onPick(e.target.value)} className={`${inputClass} text-xs`} aria-label={aria} data-field="subjectCategory" title="這個科目記進專案預算的哪個類別;「依類別預設」就跟這一類的預設一樣">
      <option value="">依類別預設</option>
      {SPEND_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {SPEND_CATEGORY_LABELS[c]}
        </option>
      ))}
    </select>
  );
  const subCell = (s: SubRow, onName: (v: string) => void, onRemove: () => void) => (
    <div className="flex items-center gap-1.5" data-subitem>
      <input value={s.name} onChange={(e) => onName(e.target.value)} maxLength={100} placeholder="項目名稱" {...field(fieldKey(scope, s.uid, "sub"))} aria-label="子項(項目名稱)" data-field="subItemName" />
      <button type="button" aria-label={`刪除子項「${s.name}」`} onClick={onRemove} className="shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
        <X size={13} />
      </button>
    </div>
  );
  const addSubCell = (value: string, onValue: (v: string) => void, onAdd: () => void, aria: string) => (
    <div className="flex items-center gap-1.5">
      <input
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), onAdd())}
        maxLength={100}
        placeholder="新增子項(項目名稱)"
        className={inputClass}
        aria-label={aria}
        data-field="newSubItemName"
      />
      <button type="button" onClick={onAdd} disabled={!value.trim()} data-subitem-add className="flex shrink-0 items-center gap-0.5 rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
        <Plus size={12} /> 加入
      </button>
    </div>
  );

  return (
    <section className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900" data-setting-type-section data-nre-category={code}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-100 bg-neutral-50 px-4 py-3 dark:border-neutral-700 dark:bg-neutral-800/50">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-block shrink-0 rounded bg-blue-100 px-1.5 text-xs font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-200" title="大項代碼固定">
              {code}
            </span>
            <input value={label} onChange={(e) => onLabel(e.target.value)} maxLength={60} placeholder={defaultLabel} aria-label="NRE 大項名稱" data-field="categoryLabel" className={`${inputClass} text-sm font-semibold`} />
          </div>
          <input value={detail} onChange={(e) => onDetail(e.target.value)} maxLength={300} placeholder={defaultDetail} aria-label="NRE 大項說明" data-field="categoryDetail" className={`${inputClass} text-xs text-neutral-600 dark:text-neutral-300`} />
        </div>
        <div className="shrink-0 text-right">
          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-200" title="這一類的簽核流程:沿用「預設簽核流程」,或取消勾選自己編人員與順序">
            <input type="checkbox" checked={followDefault} onChange={(e) => onFollowDefault(e.target.checked)} data-field="followDefault" />
            簽核流程:沿用預設
          </label>
          {!followDefault && <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-400">自己的流程(見下方)</span>}
        </div>
      </header>

      {!followDefault && <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-3 dark:border-neutral-700 dark:bg-neutral-800/30" data-setting-own-flow>{flowEditor}</div>}

      <div className="overflow-x-auto px-2 py-2">
        <table className="w-full min-w-[820px] table-fixed text-sm" data-setting-table>
          <colgroup>
            <col className="w-28" />
            <col className="w-44" />
            <col />
            <col className="w-36" />
            <col className="w-72" />
            <col className="w-8" />
          </colgroup>
          <thead>
            <tr>
              <th className={th}>會計代碼</th>
              <th className={th}>會計名稱</th>
              <th className={th}>備註(給申請人看的提示)</th>
              <th className={th}>預算類別</th>
              <th className={th}>子項(項目名稱)</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
            {rows.subjects.map((s) => {
              const span = s.subs.length + 1;
              return [
                ...s.subs.map((sub, k) => (
                  <tr key={`${s.uid}-${sub.uid}`} data-subject-row={subjectKey(s)} className="align-top">
                    {k === 0 && (
                      <>
                        <td rowSpan={span} className="p-1 align-top">
                          <input value={s.code} onChange={(e) => patchSubject(s.uid, { code: e.target.value })} maxLength={12} placeholder="代碼" {...field(fieldKey(scope, s.uid, "code"), "font-mono font-semibold")} aria-label="會計代碼" data-field="subjectCode" />
                        </td>
                        <td rowSpan={span} className="p-1 align-top">
                          <input value={s.name} onChange={(e) => patchSubject(s.uid, { name: e.target.value })} maxLength={27} placeholder="科目名稱" {...field(fieldKey(scope, s.uid, "name"))} aria-label="會計名稱" data-field="subjectName" />
                        </td>
                        <td rowSpan={span} className="p-1 align-top">
                          <input value={s.note} onChange={(e) => patchSubject(s.uid, { note: e.target.value })} maxLength={200} placeholder="備註" className={`${inputClass} text-neutral-500 dark:text-neutral-400`} aria-label="備註" data-field="subjectNote" />
                        </td>
                        <td rowSpan={span} className="p-1 align-top">
                          {catSelect(s.category ?? "", (v) => patchSubject(s.uid, { category: (v || undefined) as SpendCategory | undefined }), "預算類別")}
                        </td>
                      </>
                    )}
                    <td className="p-1">{subCell(sub, (v) => patchSub(s.uid, sub.uid, v), () => removeSub(s.uid, sub.uid))}</td>
                    {k === 0 && (
                      <td rowSpan={span} className="p-1 align-top">
                        <button type="button" aria-label={`刪除科目「${subjectKey(s)}」`} title="刪除這個會計科目(底下的子項移到「不指定科目」)" onClick={() => removeSubject(s.uid)} data-subject-remove className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                          <X size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                )),
                <tr key={`${s.uid}-add`} data-subject-row={subjectKey(s)} className="align-top">
                  {s.subs.length === 0 && (
                    <>
                      <td rowSpan={span} className="p-1 align-top">
                        <input value={s.code} onChange={(e) => patchSubject(s.uid, { code: e.target.value })} maxLength={12} placeholder="代碼" {...field(fieldKey(scope, s.uid, "code"), "font-mono font-semibold")} aria-label="會計代碼" data-field="subjectCode" />
                      </td>
                      <td rowSpan={span} className="p-1 align-top">
                        <input value={s.name} onChange={(e) => patchSubject(s.uid, { name: e.target.value })} maxLength={27} placeholder="科目名稱" {...field(fieldKey(scope, s.uid, "name"))} aria-label="會計名稱" data-field="subjectName" />
                      </td>
                      <td rowSpan={span} className="p-1 align-top">
                        <input value={s.note} onChange={(e) => patchSubject(s.uid, { note: e.target.value })} maxLength={200} placeholder="備註" className={`${inputClass} text-neutral-500 dark:text-neutral-400`} aria-label="備註" data-field="subjectNote" />
                      </td>
                      <td rowSpan={span} className="p-1 align-top">
                        {catSelect(s.category ?? "", (v) => patchSubject(s.uid, { category: (v || undefined) as SpendCategory | undefined }), "預算類別")}
                      </td>
                    </>
                  )}
                  <td className="p-1">{addSubCell(subDrafts[s.uid] ?? "", (v) => setSubDrafts((d) => ({ ...d, [s.uid]: v })), () => addSub(s.uid), `新增「${subjectKey(s)}」的子項`)}</td>
                  {s.subs.length === 0 && (
                    <td rowSpan={span} className="p-1 align-top">
                      <button type="button" aria-label={`刪除科目「${subjectKey(s)}」`} title="刪除這個會計科目" onClick={() => removeSubject(s.uid)} data-subject-remove className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
                        <X size={14} />
                      </button>
                    </td>
                  )}
                </tr>,
              ];
            })}
            {rows.subjects.length === 0 && (
              <tr data-field-key={`${scope}:subjects`}>
                <td colSpan={6} className="px-2 py-2 text-xs text-red-500">
                  至少要有一個會計科目
                </td>
              </tr>
            )}
            <tr className="bg-neutral-50/60 align-top dark:bg-neutral-800/30" data-subject-new>
              <td className="p-1">
                <input value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSubject())} maxLength={12} placeholder="新增:代碼" className={`${inputClass} font-mono font-semibold`} aria-label="新增會計代碼" data-field="newSubjectCode" />
              </td>
              <td className="p-1">
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSubject())} maxLength={27} placeholder="科目名稱" className={inputClass} aria-label="新增科目名稱" data-field="newSubjectName" />
              </td>
              <td className="p-1">
                <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSubject())} maxLength={200} placeholder="備註" className={inputClass} aria-label="新增備註" data-field="newSubjectNote" />
              </td>
              <td className="p-1">{catSelect(draft.category, (v) => setDraft({ ...draft, category: v as SpendCategory | "" }), "新增預算類別")}</td>
              <td className="p-1" colSpan={2}>
                <button type="button" onClick={addSubject} data-subject-add className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
                  <Plus size={12} /> 新增會計科目
                </button>
              </td>
            </tr>
            {(
              <tr data-subject-orphans className="align-top">
                <td colSpan={4} className="p-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="font-medium text-neutral-700 dark:text-neutral-200">不指定科目的子項</span>
                  <span className="ml-1">(沒掛在任何會計科目底下,申請時只有「還沒選會計科目」才選得到;科目被刪掉的子項也會移到這裡)</span>
                </td>
                <td className="p-1" colSpan={2}>
                  <div className="space-y-1">
                    {rows.orphans.map((o) => (
                      <div key={o.uid}>{subCell(o, (v) => patchOrphan(o.uid, v), () => removeOrphan(o.uid))}</div>
                    ))}
                    {addSubCell(subDrafts.__orphan ?? "", (v) => setSubDrafts((d) => ({ ...d, __orphan: v })), addOrphan, "新增不指定科目的子項")}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <button type="button" onClick={onResetSubjects} data-subjects-reset className="mt-1.5 flex items-center gap-1 px-2 text-[11px] text-neutral-500 hover:text-blue-600 dark:text-neutral-400" title="改回預設的會計科目(含備註;子項維持不變)">
          <RotateCcw size={11} /> 還原預設科目
        </button>
      </div>
    </section>
  );
}
