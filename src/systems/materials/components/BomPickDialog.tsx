"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/shared/components/ui/Modal";
import { actionErrorMessage } from "@/shared/lib/userError";
import { loadBomNeeds, loadBomPick, type BomPickNeed, type BomPickPhase } from "@/systems/materials/actions/bomPick";
import { inputClass } from "@/systems/materials/components/materialsUi";

export type BomPicked = { phaseId: string; product: string; lines: BomPickNeed[] };

/** 從專案的樣機 BOM 帶入備料明細:選階段與產品 → 勾選要備的料(數量 = 單台用量 × 樣機計畫台數,可以改)。不帶單價。 */
export function BomPickDialog({ boardId, open, onOpenChange, onPick }: { boardId: string; open: boolean; onOpenChange: (o: boolean) => void; onPick: (picked: BomPicked) => void }) {
  // 打開時才掛上內容:每次打開都是乾淨的狀態,effect 裡不用同步重設。
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="從專案 BOM 帶入" size="xl">
      {open && <BomPickBody boardId={boardId} onClose={() => onOpenChange(false)} onPick={onPick} />}
    </Modal>
  );
}

function BomPickBody({ boardId, onClose, onPick }: { boardId: string; onClose: () => void; onPick: (picked: BomPicked) => void }) {
  const [phases, setPhases] = useState<BomPickPhase[] | null>(null);
  const [phaseId, setPhaseId] = useState("");
  const [product, setProduct] = useState("");
  // 讀到的 BOM 連同「是哪個階段 / 產品的」一起存:換選項時舊的結果自然就不顯示(不用同步清空)。
  const [result, setResult] = useState<{ key: string; needs: BomPickNeed[]; units: number } | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadBomPick(boardId)
      .then((p) => {
        if (!alive) return;
        setPhases(p);
        const first = p[0];
        setPhaseId(first?.id ?? "");
        setProduct(first?.products[0]?.product ?? "");
      })
      .catch((err) => alive && setError(actionErrorMessage(err, "讀取 BOM 失敗")));
    return () => {
      alive = false;
    };
  }, [boardId]);

  useEffect(() => {
    if (!phaseId || !product) return;
    let alive = true;
    loadBomNeeds(boardId, phaseId, product)
      .then((r) => {
        if (!alive) return;
        setResult({ key: `${phaseId}\u0000${product}`, needs: r.needs, units: r.units });
        setChecked(new Set(r.needs.map((n) => n.bomLineId)));
        setQty(Object.fromEntries(r.needs.map((n) => [n.bomLineId, String(n.qty)])));
      })
      .catch((err) => alive && setError(actionErrorMessage(err, "讀取 BOM 失敗")));
    return () => {
      alive = false;
    };
  }, [boardId, phaseId, product]);

  const phase = phases?.find((p) => p.id === phaseId);
  const current = result && result.key === `${phaseId}\u0000${product}` ? result : null;
  const needs = current?.needs ?? null;
  const units = current?.units ?? 0;

  function confirm() {
    if (!needs) return;
    const lines = needs.filter((n) => checked.has(n.bomLineId)).map((n) => ({ ...n, qty: Number(qty[n.bomLineId]) || n.qty }));
    onPick({ phaseId, product, lines });
    onClose();
  }

  return (
    <>
      <div className="space-y-3" data-testid="bom-pick">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {phases && phases.length === 0 && <p className="text-sm text-neutral-500">這個專案還沒有任何階段有 BOM。</p>}
        {phases && phases.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-neutral-600 dark:text-neutral-300">
              階段
              <select
                value={phaseId}
                onChange={(e) => {
                  setPhaseId(e.target.value);
                  setProduct(phases.find((p) => p.id === e.target.value)?.products[0]?.product ?? "");
                }}
                className={`${inputClass} mt-1 w-44`}
              >
                {phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-neutral-600 dark:text-neutral-300">
              產品
              <select value={product} onChange={(e) => setProduct(e.target.value)} className={`${inputClass} mt-1 w-44`}>
                {(phase?.products ?? []).map((p) => (
                  <option key={p.product} value={p.product}>
                    {p.product}({p.lineCount} 列)
                  </option>
                ))}
              </select>
            </label>
            {needs && (
              <span className={`text-xs ${units > 0 ? "text-neutral-500" : "text-amber-600"}`}>
                {units > 0 ? `樣機計畫排 ${units} 台,數量已乘上台數(可以改)` : "樣機計畫還沒排這個產品在這個階段的台數,數量先當 1 台"}
              </span>
            )}
          </div>
        )}
        {needs === null && phases && phases.length > 0 && <p className="text-sm text-neutral-400">讀取中…</p>}
        {needs && needs.length === 0 && <p className="text-sm text-neutral-500">這份 BOM 沒有要備的料。</p>}
        {needs && needs.length > 0 && (
          <div className="max-h-[50vh] overflow-auto rounded-md border border-neutral-200 dark:border-neutral-700">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-neutral-50 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                <tr>
                  <th className="w-8 px-2 py-1.5">
                    <input
                      type="checkbox"
                      checked={checked.size === needs.length}
                      onChange={(e) => setChecked(e.target.checked ? new Set(needs.map((n) => n.bomLineId)) : new Set())}
                      aria-label="全選"
                    />
                  </th>
                  <th className="px-2 py-1.5 font-medium">品名</th>
                  <th className="px-2 py-1.5 font-medium">料號</th>
                  <th className="px-2 py-1.5 font-medium">位置</th>
                  <th className="px-2 py-1.5 text-right font-medium">單台</th>
                  <th className="w-24 px-2 py-1.5 font-medium">申請數量</th>
                </tr>
              </thead>
              <tbody>
                {needs.map((n) => (
                  <tr key={n.bomLineId} className="border-t border-neutral-100 dark:border-neutral-800">
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        checked={checked.has(n.bomLineId)}
                        onChange={() =>
                          setChecked((s) => {
                            const x = new Set(s);
                            if (x.has(n.bomLineId)) x.delete(n.bomLineId);
                            else x.add(n.bomLineId);
                            return x;
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-1.5">{n.name}</td>
                    <td className="px-2 py-1.5">
                      {n.partNo || <span className="text-neutral-400">(BOM 沒填)</span>}
                      <span className={`ml-1 ${n.partId ? "text-emerald-600" : "text-amber-600"}`}>{n.partId ? "已建檔" : "料號未建檔"}</span>
                    </td>
                    <td className="px-2 py-1.5 text-neutral-500">{n.path}</td>
                    <td className="px-2 py-1.5 text-right">{n.perUnitQty}</td>
                    <td className="px-2 py-1.5">
                      <input value={qty[n.bomLineId] ?? ""} onChange={(e) => setQty({ ...qty, [n.bomLineId]: e.target.value })} inputMode="decimal" className={`${inputClass} py-0.5`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
            取消
          </button>
          <button type="button" onClick={confirm} disabled={!needs || checked.size === 0} data-testid="bom-pick-confirm" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
            帶入 {checked.size} 筆
          </button>
        </div>
      </div>
    </>
  );
}
