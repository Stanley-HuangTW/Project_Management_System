"use client";

import { useCallback, useEffect, useState } from "react";
import type { GroupRole } from "@prisma/client";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { PROJECT_ROLE_LABELS } from "@/lib/projectRoles";
import { deleteGateTemplate, listGateTemplates, saveGateTemplate, type GateTemplateRow } from "@/lib/actions/gateTemplate";

type Data = Awaited<ReturnType<typeof listGateTemplates>>;
type Draft = Omit<GateTemplateRow, "id"> & { id: string | null };

const ROLES = Object.keys(PROJECT_ROLE_LABELS) as GroupRole[];
const EMPTY: Draft = { id: null, name: "", description: "", criteria: [{ text: "", required: true }], signerRoles: [], signerOrgNodeIds: [] };
const field = "rounded-md border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900";

/** 公司共用的閘門範本:出口條件與必簽單位。看板新增閘門時選一個套用。 */
export function GateTemplateCard() {
  const { notify, confirm } = useDialogs();
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => setData(await listGateTemplates()), []);
  useEffect(() => {
    let cancelled = false;
    void listGateTemplates().then((d) => {
      if (!cancelled) setData(d);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const unitNames = (t: { signerRoles: GroupRole[]; signerOrgNodeIds: string[] }) => [
    ...t.signerRoles.map((r) => PROJECT_ROLE_LABELS[r]),
    ...t.signerOrgNodeIds.map((id) => data?.departments.find((d) => d.id === id)?.name ?? "(已刪除的部門)"),
  ];

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const result = await saveGateTemplate(draft);
      if (result.error) {
        await notify(result.error, { title: "無法儲存範本" });
        return;
      }
      await reload();
      setDraft(null);
    } finally {
      setBusy(false);
    }
  }

  function toggle<T>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  }

  return (
    <section data-gate-templates className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">階段閘門範本</h2>
        <button type="button" onClick={() => setDraft(EMPTY)} className="ml-auto flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
          <Plus size={14} /> 新增範本
        </button>
      </div>
      <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
        看板新增閘門時可套用範本。套用後,必要條件不能刪、必簽單位全部同意才能放行(沒有「有條件放行」)。改範本不影響已經建立的閘門。
      </p>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {data?.templates.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="font-medium text-neutral-800 dark:text-neutral-100">{t.name}</span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              {t.criteria.length} 條 · 必簽:{unitNames(t).join("、") || "(未設定)"}
            </span>
            <button type="button" onClick={() => setDraft({ ...t, description: t.description ?? "" })} className="ml-auto rounded p-1 text-neutral-400 hover:text-blue-600" aria-label={`編輯範本 ${t.name}`}>
              <Pencil size={13} />
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!(await confirm(`刪除範本「${t.name}」?已經建立的閘門不受影響。`, { title: "刪除範本", confirmLabel: "刪除", danger: true }))) return;
                const result = await deleteGateTemplate(t.id);
                if (result.error) await notify(result.error, { title: "無法刪除" });
                await reload();
              }}
              className="rounded p-1 text-neutral-400 hover:text-red-600"
              aria-label={`刪除範本 ${t.name}`}
            >
              <Trash2 size={13} />
            </button>
          </li>
        ))}
        {data && data.templates.length === 0 && <li className="py-2 text-xs text-neutral-400">還沒有範本。</li>}
      </ul>

      <Modal open={draft !== null} onOpenChange={(open) => !open && setDraft(null)} title={draft?.id ? "修改閘門範本" : "新增閘門範本"} size="xl">
        {draft && (
          <div className="space-y-3">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="範本名稱,例如 EVT 出口審查" className={`${field} w-full`} aria-label="範本名稱" />
            <input value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="說明(選填)" className={`${field} w-full`} aria-label="範本說明" />

            <div>
              <p className="mb-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">必簽單位:專案角色(套用的看板上擔任這個角色的人)</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {ROLES.map((r) => (
                  <label key={r} className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={draft.signerRoles.includes(r)} onChange={() => setDraft({ ...draft, signerRoles: toggle(draft.signerRoles, r) })} />
                    {PROJECT_ROLE_LABELS[r]}
                  </label>
                ))}
              </div>
              <p className="mb-1 mt-2 text-xs font-medium text-neutral-600 dark:text-neutral-300">必簽單位:部門(由組織圖上的部門主管簽,例如採購、售後、測試)</p>
              <div className="flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-y-auto">
                {data?.departments.map((d) => (
                  <label key={d.id} className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={draft.signerOrgNodeIds.includes(d.id)} onChange={() => setDraft({ ...draft, signerOrgNodeIds: toggle(draft.signerOrgNodeIds, d.id) })} />
                    {d.name}
                    {!d.hasHead && <span className="text-amber-600">(未設主管)</span>}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">出口條件(勾「必要」的,套用後不能刪)</p>
              <ul className="max-h-[40vh] space-y-1 overflow-y-auto">
                {draft.criteria.map((c, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <input
                      value={c.text}
                      onChange={(e) => setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                      className={`${field} min-w-0 flex-1`}
                      aria-label={`條件 ${i + 1}`}
                    />
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={c.required} onChange={(e) => setDraft({ ...draft, criteria: draft.criteria.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)) })} />
                      必要
                    </label>
                    <button type="button" onClick={() => setDraft({ ...draft, criteria: draft.criteria.filter((_, j) => j !== i) })} className="text-neutral-400 hover:text-red-600" aria-label={`移除條件 ${i + 1}`}>
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => setDraft({ ...draft, criteria: [...draft.criteria, { text: "", required: true }] })} className="mt-1 flex items-center gap-1 text-xs text-blue-600 hover:underline">
                <Plus size={12} /> 加一條
              </button>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className="rounded-md px-3 py-1.5 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
                取消
              </button>
              <button type="button" disabled={busy || !draft.name.trim()} onClick={save} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                儲存
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
