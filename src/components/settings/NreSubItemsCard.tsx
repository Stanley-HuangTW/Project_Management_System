"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { deleteNreSubItem, listNreSubItems, saveNreSubItem } from "@/lib/actions/nreSubItems";
import type { NreSubItemRow } from "@/lib/actions/nre";
import { NRE_LABELS, NRE_SECTIONS, type NreCategoryKey } from "@/lib/nre";
import { knownErrorMessage } from "@/shared/lib/userError";

const fieldClass =
  "rounded-md border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-blue-500 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900";

/** 一個已存在的子項:離開輸入框才存(名稱、會計科目各自一格)。 */
function SubjectSelect({ value, options, onChange, disabled, label }: { value: string; options: { key: string; note: string }[]; onChange: (next: string) => void; disabled: boolean; label: string }) {
  // 目前綁的科目不在清單裡(費用申請那邊改過清單)也留著,不然會顯示成空白、存的時候被清掉。
  const keys = options.map((o) => o.key);
  const all = value && !keys.includes(value) ? [value, ...keys] : keys;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={label} title={options.find((o) => o.key === value)?.note || undefined} className={`${fieldClass} w-60`}>
      <option value="">(沒有固定科目)</option>
      {all.map((k) => (
        <option key={k} value={k}>
          {k}
        </option>
      ))}
    </select>
  );
}

function SubItemRow({ item, options, busy, onSave, onDelete }: { item: NreSubItemRow; options: { key: string; note: string }[]; busy: boolean; onSave: (next: NreSubItemRow) => void; onDelete: () => void }) {
  const [name, setName] = useState(item.name);
  const commit = (nextName: string, nextSubject: string) => {
    if (nextName.trim() === item.name && nextSubject.trim() === item.subject) return;
    onSave({ ...item, name: nextName, subject: nextSubject });
  };
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-1.5">
      <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => commit(name, item.subject)} disabled={busy} aria-label="費用內容說明" className={`${fieldClass} min-w-[16rem] flex-1`} />
      <SubjectSelect value={item.subject} options={options} onChange={(next) => commit(name, next)} disabled={busy} label="會計科目" />
      <button type="button" disabled={busy} onClick={onDelete} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 dark:hover:bg-neutral-800" aria-label={`刪除「${item.name}」`}>
        <Trash2 size={14} />
      </button>
    </li>
  );
}

/**
 * NRE 報價單的「子項」:每一大項(A 樣機製作、B 物料設備-測試、C 模具與治具、D 委外與認證、E 出差費用)底下可選的費用內容說明,
 * 每個子項綁一個會計科目(跟費用申請系統同樣的「代碼 名稱」格式)。報價單選了子項就自動帶出科目。
 * 刪掉子項不會動到已經填好的報價(只是那一列變回沒有子項,會計科目還留著)。只有管理者看得到這張卡。
 */
export function NreSubItemsCard() {
  const { notify, confirm } = useDialogs();
  const [items, setItems] = useState<NreSubItemRow[]>([]);
  /** 每一大項可以綁的會計科目(費用申請設定頁那一類的清單)。 */
  const [subjects, setSubjects] = useState<Record<string, { key: string; note: string }[]>>({});
  const apply = (data: Awaited<ReturnType<typeof listNreSubItems>>) => {
    setItems(data.items);
    setSubjects(data.subjects);
  };
  const [busy, setBusy] = useState(false);
  /** 新增用的草稿,每一大項一份。 */
  const [drafts, setDrafts] = useState<Record<string, { name: string; subject: string; category: NreCategoryKey }>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const data = await listNreSubItems();
      if (!cancelled) apply(data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(work: () => Promise<{ error?: string }>, failTitle: string): Promise<boolean> {
    setBusy(true);
    try {
      const result = await work();
      if (result.error) {
        await notify(result.error, { title: failTitle });
        return false;
      }
      apply(await listNreSubItems());
      return true;
    } catch (err) {
      await notify(knownErrorMessage(err, "操作失敗"), { title: failTitle });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-nre-sub-items className="max-w-3xl rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900">
      <p className="mb-1 text-sm font-medium text-neutral-900 dark:text-neutral-100">NRE 報價單的子項(費用內容說明 → 會計科目)</p>
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        每一大項底下可以選的費用內容說明,各自綁一個會計科目——<b>科目只能從費用申請設定頁那一類的會計科目清單選</b>,
        所以專案管理的 NRE 報價單與費用申請的申請表單用的是同一份子項與科目。選了子項就自動帶出科目;沒有固定科目的留空,由填的人自己選。
        <b>刪除子項不會動到已經填好的報價。</b>
      </p>
      <div className="space-y-3">
        {NRE_SECTIONS.filter((s) => s.key !== "LABOUR").map((section) => {
          const rows = items.filter((i) => section.categories.includes(i.category));
          const draft = drafts[section.key] ?? { name: "", subject: "", category: section.categories[0] };
          const setDraft = (next: typeof draft) => setDrafts((prev) => ({ ...prev, [section.key]: next }));
          return (
            <section key={section.key} data-nre-sub-section={section.key}>
              <h4 className="mb-1 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                {section.code} {section.label}
              </h4>
              {rows.length > 0 && (
                <ul className="mb-1.5 divide-y divide-neutral-100 rounded-md border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700">
                  {rows.map((item) => (
                    <SubItemRow
                      key={`${item.id}:${item.name}:${item.subject}`}
                      item={item}
                      options={subjects[section.key] ?? []}
                      busy={busy}
                      onSave={(next) => void run(() => saveNreSubItem({ id: next.id, category: next.category, name: next.name, subject: next.subject }), "無法儲存")}
                      onDelete={async () => {
                        if (!(await confirm(`刪除子項「${item.name}」?已經選了它的報價列會變回沒有子項(金額與會計科目不變)。`, { title: "刪除子項", confirmLabel: "刪除" }))) return;
                        await run(() => deleteNreSubItem(item.id), "無法刪除");
                      }}
                    />
                  ))}
                </ul>
              )}
              <div
                className="flex flex-wrap items-center gap-2"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.name.trim() !== "") {
                    e.preventDefault();
                    void run(() => saveNreSubItem(draft), "無法新增").then((ok) => ok && setDraft({ ...draft, name: "", subject: "" }));
                  }
                }}
              >
                {section.categories.length > 1 && (
                  <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as NreCategoryKey })} className={fieldClass} aria-label="類別">
                    {section.categories.map((c) => (
                      <option key={c} value={c}>
                        {NRE_LABELS[c]}
                      </option>
                    ))}
                  </select>
                )}
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="費用內容說明" className={`${fieldClass} min-w-[16rem] flex-1`} aria-label="新子項的費用內容說明" />
                <SubjectSelect value={draft.subject} options={subjects[section.key] ?? []} onChange={(next) => setDraft({ ...draft, subject: next })} disabled={busy} label="新子項的會計科目" />
                <button
                  type="button"
                  disabled={busy || draft.name.trim() === ""}
                  onClick={() => void run(() => saveNreSubItem(draft), "無法新增").then((ok) => ok && setDraft({ ...draft, name: "", subject: "" }))}
                  className="flex items-center gap-0.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <Plus size={12} /> 加入
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
