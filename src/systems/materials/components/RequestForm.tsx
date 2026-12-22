"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ListPlus, Plus, Trash2 } from "lucide-react";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { actionErrorMessage } from "@/shared/lib/userError";
import { deleteDraft, saveRequest, submitRequest } from "@/systems/materials/actions/requests";
import type { PickerOptions } from "@/systems/materials/lib/requestsServer";
import { BomPickDialog } from "@/systems/materials/components/BomPickDialog";
import { Field, inputClass } from "@/systems/materials/components/materialsUi";

type LineForm = { key: string; partId: string; partNoText: string; name: string; spec: string; qty: string; unit: string; neededBy: string; note: string; bomLineId: string };

export type RequestFormInitial = {
  id: string;
  title: string;
  purpose: string;
  boardId: string | null;
  phaseId: string | null;
  product: string;
  neededBy: string | null;
  urgent: boolean;
  lines: { partId: string | null; partNoText: string; name: string; spec: string; qty: number; unit: string; neededBy: string | null; note: string; bomLineId: string | null }[];
};

let seq = 0;
const nextKey = () => `l${++seq}`;
const emptyLine = (): LineForm => ({ key: nextKey(), partId: "", partNoText: "", name: "", spec: "", qty: "1", unit: "pcs", neededBy: "", note: "", bomLineId: "" });

/** 新增 / 修改備料申請(草稿)。可以存草稿、送出;從專案 BOM 帶入明細。 */
export function RequestForm({ options, initial }: { options: PickerOptions; initial?: RequestFormInitial }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [purpose, setPurpose] = useState(initial?.purpose ?? "");
  const [boardId, setBoardId] = useState(initial?.boardId ?? "");
  const [phaseId, setPhaseId] = useState(initial?.phaseId ?? "");
  const [product, setProduct] = useState(initial?.product ?? "");
  const [neededBy, setNeededBy] = useState(initial?.neededBy ?? "");
  const [urgent, setUrgent] = useState(initial?.urgent ?? false);
  const [lines, setLines] = useState<LineForm[]>(
    initial && initial.lines.length > 0
      ? initial.lines.map((l) => ({ key: nextKey(), partId: l.partId ?? "", partNoText: l.partNoText, name: l.name, spec: l.spec, qty: String(l.qty), unit: l.unit, neededBy: l.neededBy ?? "", note: l.note, bomLineId: l.bomLineId ?? "" }))
      : [emptyLine()]
  );
  const [bomOpen, setBomOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "submit" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const partOptions = useMemo(() => options.parts.map((p) => ({ value: p.id, label: `${p.partNo}  ${p.name}`, hint: p.spec })), [options.parts]);
  const partById = useMemo(() => new Map(options.parts.map((p) => [p.id, p])), [options.parts]);

  function setLine(key: string, patch: Partial<LineForm>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function pickPart(key: string, partId: string) {
    const p = partById.get(partId);
    setLine(key, p ? { partId, partNoText: "", name: p.name, spec: p.spec, unit: p.unit } : { partId: "" });
  }

  function payload() {
    return {
      title,
      purpose,
      boardId: boardId || null,
      phaseId: boardId ? phaseId || null : null,
      product: boardId ? product : "",
      neededBy: neededBy || null,
      urgent,
      lines: lines.map((l) => ({ partId: l.partId || null, partNoText: l.partNoText, name: l.name, spec: l.spec, qty: l.qty, unit: l.unit, neededBy: l.neededBy || null, note: l.note, bomLineId: l.bomLineId || null })),
    };
  }

  async function save(thenSubmit: boolean) {
    setBusy(thenSubmit ? "submit" : "save");
    setError(null);
    try {
      const { id } = await saveRequest(initial?.id ?? null, payload());
      if (thenSubmit) await submitRequest(id);
      router.push(`/materials/${id}`);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, thenSubmit ? "送出失敗" : "儲存失敗"));
      setBusy(null);
    }
  }

  async function remove() {
    if (!initial || !window.confirm("確定要刪除這張草稿嗎?")) return;
    setBusy("delete");
    try {
      await deleteDraft(initial.id);
      router.push("/materials");
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "刪除失敗"));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4" data-testid="request-form">
      <div className="grid gap-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900 sm:grid-cols-2">
        <Field label="申請事由 / 標題" required className="sm:col-span-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如:M3 EVT 第二批樣機備料" className={inputClass} data-testid="req-title" />
        </Field>
        <Field label="專案(沒有就不選,當一般備料)">
          <SearchableSelect
            options={options.boards.map((b) => ({ value: b.id, label: b.name }))}
            value={boardId}
            onChange={(v) => {
              setBoardId(v);
              if (v !== boardId) {
                setPhaseId("");
                setProduct("");
              }
            }}
            emptyLabel="不綁專案(一般備料)"
            placeholder="不綁專案(一般備料)"
          />
        </Field>
        <Field label="希望備齊的日期(每一筆可以再各自填)">
          <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className={inputClass} data-testid="req-needed" />
        </Field>
        <Field label="說明" className="sm:col-span-2">
          <textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={2} className={inputClass} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-200">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> 急件(採購佇列會排在前面)
        </label>
        {boardId && phaseId && product && <p className="text-xs text-neutral-500 dark:text-neutral-400">BOM 來源:{product}</p>}
      </div>

      <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">備料明細({lines.length} 筆)</h2>
          <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} data-testid="req-add-line" className="ml-auto flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800">
            <Plus size={14} /> 新增一筆
          </button>
          <button
            type="button"
            onClick={() => setBomOpen(true)}
            disabled={!boardId}
            title={boardId ? "從這個專案的樣機 BOM 帶入要備的料" : "先選專案才能從 BOM 帶入"}
            data-testid="req-from-bom"
            className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-600 dark:hover:bg-neutral-800"
          >
            <ListPlus size={14} /> 從專案 BOM 帶入
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="text-xs text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="w-64 px-1 py-1 font-medium">料號(沒有就留空、手填品名)</th>
                <th className="px-1 py-1 font-medium">品名 *</th>
                <th className="px-1 py-1 font-medium">規格</th>
                <th className="w-24 px-1 py-1 font-medium">數量 *</th>
                <th className="w-20 px-1 py-1 font-medium">單位</th>
                <th className="w-36 px-1 py-1 font-medium">需求日</th>
                <th className="px-1 py-1 font-medium">備註</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className="align-top" data-testid="req-line">
                  <td className="px-1 py-1">
                    <SearchableSelect options={partOptions} value={l.partId} onChange={(v) => pickPart(l.key, v)} emptyLabel="新料號待建(手填)" placeholder="選擇料號" />
                    {!l.partId && <input value={l.partNoText} onChange={(e) => setLine(l.key, { partNoText: e.target.value })} placeholder="料號(選填)" className={`${inputClass} mt-1`} />}
                    {l.bomLineId && <span className="text-[10px] text-neutral-400">來自 BOM</span>}
                  </td>
                  <td className="px-1 py-1">
                    <input value={l.name} onChange={(e) => setLine(l.key, { name: e.target.value })} className={inputClass} data-testid={`req-name-${i}`} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={l.spec} onChange={(e) => setLine(l.key, { spec: e.target.value })} className={inputClass} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} inputMode="decimal" className={inputClass} data-testid={`req-qty-${i}`} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} className={inputClass} />
                  </td>
                  <td className="px-1 py-1">
                    <input type="date" value={l.neededBy} onChange={(e) => setLine(l.key, { neededBy: e.target.value })} className={inputClass} />
                  </td>
                  <td className="px-1 py-1">
                    <input value={l.note} onChange={(e) => setLine(l.key, { note: e.target.value })} className={inputClass} />
                  </td>
                  <td className="px-1 py-1">
                    <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="刪除這一筆" className="p-1.5 text-neutral-400 hover:text-red-600">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-600" data-testid="req-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void save(true)} disabled={busy !== null} data-testid="req-submit" className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {busy === "submit" ? "送出中…" : "送出給採購"}
        </button>
        <button type="button" onClick={() => void save(false)} disabled={busy !== null} data-testid="req-save" className="rounded-md border border-neutral-300 px-4 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-600 dark:hover:bg-neutral-800">
          {busy === "save" ? "儲存中…" : "存成草稿"}
        </button>
        {initial && (
          <button type="button" onClick={() => void remove()} disabled={busy !== null} className="ml-auto text-sm text-red-600 hover:underline disabled:opacity-50">
            刪除草稿
          </button>
        )}
      </div>

      {boardId && (
        <BomPickDialog
          boardId={boardId}
          open={bomOpen}
          onOpenChange={setBomOpen}
          onPick={(picked) => {
            setPhaseId(picked.phaseId);
            setProduct(picked.product);
            setLines((ls) => [
              // 原本只有一列空白的就把它換掉。
              ...ls.filter((l) => l.name.trim() !== "" || l.partId !== ""),
              ...picked.lines.map((n) => ({
                key: nextKey(),
                partId: n.partId ?? "",
                partNoText: n.partId ? "" : n.partNumber,
                name: n.name,
                spec: "",
                qty: String(n.qty),
                unit: n.unit,
                neededBy: n.deliveryDate ?? "",
                note: n.path ? `BOM:${n.path}` : "",
                bomLineId: n.bomLineId,
              })),
            ]);
          }}
        />
      )}
    </div>
  );
}
