"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/shared/components/ui/Modal";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { actionErrorMessage } from "@/shared/lib/userError";
import { updateLines } from "@/systems/materials/actions/queue";
import { LINE_STATUS_LABELS, buyerTargets, type LinePatch, type LineStatus } from "@/systems/materials/lib/materialsFlow";
import { Field, inputClass } from "@/systems/materials/components/materialsUi";

export type UpdateTarget = { id: string; name: string; status: LineStatus; qty: number; vendorId: string | null; vendorName: string; poNo: string; etaDate: string | null; receivedQty: number };

/**
 * 採購更新備料狀態:可以一次更新很多筆(套同一組廠商 / 採購單號 / 預計到貨日)。
 * 下拉只列「選到的每一筆都能改成的狀態」;每個狀態要填什麼由伺服器規則檢查,這裡只是把該填的欄位顯示出來。
 */
export function LineUpdateDialog({
  open,
  onOpenChange,
  targets,
  vendors,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: UpdateTarget[];
  vendors: { id: string; name: string }[];
  onDone: () => void;
}) {
  const allowed = useMemo(() => {
    if (targets.length === 0) return [] as LineStatus[];
    return buyerTargets(targets[0].status).filter((s) => targets.every((t) => buyerTargets(t.status).includes(s)));
  }, [targets]);
  const single = targets.length === 1 ? targets[0] : null;

  const [to, setTo] = useState<LineStatus | "">("");
  const [vendorId, setVendorId] = useState(single?.vendorId ?? "");
  const [vendorText, setVendorText] = useState(single && !single.vendorId ? single.vendorName : "");
  const [poNo, setPoNo] = useState(single?.poNo ?? "");
  const [etaDate, setEtaDate] = useState(single?.etaDate ?? "");
  const [receivedQty, setReceivedQty] = useState(single && single.receivedQty > 0 ? String(single.receivedQty) : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = to || allowed[0] || "";
  const showOrder = status === "ORDERED" || status === "PARTIAL" || status === "QUOTING";
  const needsReason = status === "ON_HOLD" || status === "RETURNED" || status === "CANCELED";

  async function submit() {
    if (!status) return;
    setBusy(true);
    setError(null);
    const patch: LinePatch = { reason };
    if (showOrder) {
      if (vendorId) patch.vendorId = vendorId;
      else if (vendorText.trim()) {
        patch.vendorId = null;
        patch.vendorText = vendorText;
      }
      if (poNo.trim()) patch.poNo = poNo;
      if (etaDate) patch.etaDate = etaDate;
    }
    if (status === "PARTIAL" || status === "RECEIVED") patch.receivedQty = receivedQty.trim() === "" ? null : Number(receivedQty);
    try {
      await updateLines(targets.map((t) => t.id), status, patch);
      onOpenChange(false);
      onDone();
    } catch (err) {
      setError(actionErrorMessage(err, "更新失敗"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`更新備料狀態(${targets.length} 筆)`} size="md">
      {allowed.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-300">選到的明細目前的狀態沒有共同能改成的狀態,請分開處理。</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-3"
        >
          <p className="max-h-16 overflow-y-auto text-xs text-neutral-500 dark:text-neutral-400">{targets.map((t) => t.name).join("、")}</p>
          <Field label="改成">
            <select value={status} onChange={(e) => setTo(e.target.value as LineStatus)} className={inputClass} data-testid="update-status">
              {allowed.map((s) => (
                <option key={s} value={s}>
                  {LINE_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
          {showOrder && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={status === "ORDERED" ? "廠商(下單必填)" : "廠商"} className="sm:col-span-2">
                <SearchableSelect options={vendors.map((v) => ({ value: v.id, label: v.name }))} value={vendorId} onChange={setVendorId} emptyLabel="不用主檔廠商(手寫)" placeholder="選擇廠商" />
                {!vendorId && <input value={vendorText} onChange={(e) => setVendorText(e.target.value)} placeholder="主檔沒有的廠商,直接寫名稱" className={`${inputClass} mt-1`} />}
              </Field>
              <Field label="ERP 採購單號">
                <input value={poNo} onChange={(e) => setPoNo(e.target.value)} className={inputClass} data-testid="update-po" />
              </Field>
              <Field label={status === "ORDERED" ? "預計到貨日(下單必填)" : "預計到貨日"}>
                <input type="date" value={etaDate} onChange={(e) => setEtaDate(e.target.value)} className={inputClass} data-testid="update-eta" />
              </Field>
            </div>
          )}
          {(status === "PARTIAL" || status === "RECEIVED") && (
            <Field label={status === "PARTIAL" ? "已到數量(累計,小於申請數量)" : "已到數量(空白 = 全數到齊)"}>
              <input value={receivedQty} onChange={(e) => setReceivedQty(e.target.value)} inputMode="decimal" className={inputClass} data-testid="update-received" />
            </Field>
          )}
          <Field label={needsReason ? "原因(必填,申請人會看到)" : "備註(選填)"}>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={inputClass} data-testid="update-reason" />
          </Field>
          {error && (
            <p className="text-sm text-red-600" data-testid="update-error">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
              取消
            </button>
            <button type="submit" disabled={busy} data-testid="update-save" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
              {busy ? "更新中…" : "更新"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
