"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { deleteNreSubItem, listNreSubItems, saveNreSubItem, type NreSubjectOption } from "@/lib/actions/nreSubItems";
import type { NreSubItemRow } from "@/lib/actions/nre";
import { NRE_SECTIONS, NRE_SECTION_EXPENSE_TYPE } from "@/lib/nre";
import { splitSubject, type ExpenseSubjectType } from "@/shared/lib/expenseSubjects";
import { expenseTypeOfNreCategory } from "@/shared/lib/nreSubItems";
import { knownErrorMessage } from "@/shared/lib/userError";

const fieldClass =
  "rounded-md border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-blue-500 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900";

/** 一個已存在的子項:離開輸入框才存名稱。 */
function SubItemRow({ item, busy, onRename, onDelete }: { item: NreSubItemRow; busy: boolean; onRename: (name: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(item.name);
  return (
    <li className="flex items-center gap-2 py-0.5">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() !== item.name && onRename(name)}
        disabled={busy}
        aria-label="子項(費用內容說明)"
        className={`${fieldClass} min-w-[14rem] flex-1`}
      />
      <button type="button" disabled={busy} onClick={onDelete} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-red-600 dark:hover:bg-neutral-800" aria-label={`刪除「${item.name}」`}>
        <Trash2 size={14} />
      </button>
    </li>
  );
}

/**
 * NRE 報價單與費用申請共用的「子項」:每個會計科目底下可以自己新增的費用內容(例如 6360 材料費 → 物料、PCB 製作、機台模型購買、客製件單體)。
 * 報價單與申請表單都是 NRE 大項 → 會計科目 → 子項 → 細項說明(各專案自己填)。
 * 科目清單來自費用申請設定頁(那邊改科目,這裡就跟著);「沒有指定科目」的子項,只有還沒選會計科目時才會列出來。
 * 刪除子項不會動到已經填好的報價與申請。只有管理者看得到這張卡。
 */
export function NreSubItemsCard() {
  const { notify, confirm } = useDialogs();
  const [items, setItems] = useState<NreSubItemRow[]>([]);
  const [subjects, setSubjects] = useState<Record<ExpenseSubjectType, NreSubjectOption[]> | null>(null);
  const [busy, setBusy] = useState(false);
  /** 新增用的草稿,每個「類型 + 科目」一份。 */
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const apply = (data: Awaited<ReturnType<typeof listNreSubItems>>) => {
    setItems(data.items);
    setSubjects(data.subjects);
  };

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

  const add = async (type: ExpenseSubjectType, subject: string, name: string, draftKey: string) => {
    if (name.trim() === "") return;
    if (await run(() => saveNreSubItem({ type, subject, name }), "無法新增")) setDrafts((prev) => ({ ...prev, [draftKey]: "" }));
  };

  return (
    <div data-nre-sub-items className="max-w-4xl rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900">
      <p className="mb-1 text-sm font-medium text-neutral-900 dark:text-neutral-100">NRE 子項(NRE 大項 → 會計科目 → 子項)</p>
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        每個會計科目底下可以自己新增費用內容(子項)。專案管理的 NRE 報價單與費用申請的申請表單都是:先選 NRE 大項,再選會計科目,再選子項,細項說明由各專案自己填。
        科目清單來自費用申請設定頁;<b>沒有指定科目的子項,只有還沒選會計科目時才列得出來(選了科目就只列掛在那個科目底下的)。</b><b>刪除子項不會動到已經填好的報價與申請。</b>
      </p>
      {subjects === null ? (
        <p className="text-xs text-neutral-400">載入中...</p>
      ) : (
        <div className="space-y-4">
          {NRE_SECTIONS.map((section) => {
            const type = NRE_SECTION_EXPENSE_TYPE[section.key];
            if (!type) return null;
            const typeItems = items.filter((i) => expenseTypeOfNreCategory(i.category) === type);
            const listed = subjects[type];
            const known = new Set(listed.map((s) => s.key));
            // 科目清單裡沒有的(費用申請那邊改過清單、舊的子項還掛著)另外一組,才不會看不到。
            const orphanSubjects = [...new Set(typeItems.map((i) => i.subject).filter((s) => s !== "" && !known.has(s)))];
            const groups: { key: string; subject: string; title: string; note?: string }[] = [
              ...listed.map((s) => {
                const { code, name } = splitSubject(s.key);
                return { key: s.key, subject: s.key, title: code ? `${code} ${name}` : name, note: s.note };
              }),
              ...orphanSubjects.map((s) => ({ key: s, subject: s, title: `${s}(不在科目清單裡了)` })),
              { key: "", subject: "", title: "沒有指定科目(還沒選會計科目時才列出來)" },
            ];
            return (
              <section key={section.key} data-nre-sub-section={section.key} className="rounded-md border border-neutral-200 dark:border-neutral-700">
                <h4 className="border-b border-neutral-100 bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:border-neutral-800 dark:bg-neutral-800/50 dark:text-neutral-200">
                  {section.code} {section.label}
                </h4>
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {groups.map((group) => {
                    const rows = typeItems.filter((i) => i.subject === group.subject);
                    const draftKey = `${type}|${group.key}`;
                    const draft = drafts[draftKey] ?? "";
                    return (
                      <div key={draftKey} data-nre-sub-subject={group.key} className="px-3 py-2">
                        <p className="mb-1 text-xs font-medium text-neutral-800 dark:text-neutral-100" title={group.note || undefined}>
                          {group.title}
                        </p>
                        {rows.length > 0 && (
                          <ul className="mb-1">
                            {rows.map((item) => (
                              <SubItemRow
                                key={`${item.id}:${item.name}`}
                                item={item}
                                busy={busy}
                                onRename={(name) => void run(() => saveNreSubItem({ id: item.id, type, subject: item.subject, name }), "無法儲存")}
                                onDelete={async () => {
                                  if (!(await confirm(`刪除子項「${item.name}」?已經選了它的報價列會變回沒有子項(金額與會計科目不變)。`, { title: "刪除子項", confirmLabel: "刪除" }))) return;
                                  await run(() => deleteNreSubItem(item.id), "無法刪除");
                                }}
                              />
                            ))}
                          </ul>
                        )}
                        <div
                          className="flex items-center gap-2"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              void add(type, group.subject, draft, draftKey);
                            }
                          }}
                        >
                          <input
                            value={draft}
                            onChange={(e) => setDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))}
                            placeholder="新增子項(費用內容說明)"
                            aria-label={`新增「${group.title}」的子項`}
                            className={`${fieldClass} min-w-[14rem] flex-1`}
                          />
                          <button
                            type="button"
                            disabled={busy || draft.trim() === ""}
                            onClick={() => void add(type, group.subject, draft, draftKey)}
                            className="flex items-center gap-0.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                          >
                            <Plus size={12} /> 加入
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
