"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/shared/components/ui/Modal";
import { actionErrorMessage } from "@/shared/lib/userError";
import { claimLines } from "@/systems/materials/actions/queue";
import { addNote, cancelLines, resubmitLine, submitRequest } from "@/systems/materials/actions/requests";
import { LINE_STATUS_LABELS, REQUEST_STATUS_LABELS, buyerTargets, canRequesterCancelLine, isLineClosed } from "@/systems/materials/lib/materialsFlow";
import type { LineDto, RequestDetail } from "@/systems/materials/lib/requestsServer";
import { LineUpdateDialog } from "@/systems/materials/components/LineUpdateDialog";
import { Field, StatusBadge, inputClass } from "@/systems/materials/components/materialsUi";

/** 台北時間 MM/DD HH:mm。不用 toLocaleString:伺服器與瀏覽器的語系資料產生的字元不完全一樣,會造成 hydration 不一致。 */
const fmt = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 8 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

/** 申請單詳細:每筆明細的備料狀態(誰接單、廠商、預計到貨)、時間軸;申請人可取消 / 補資料,採購可接單 / 更新狀態。 */
export function RequestDetailView({
  detail,
  isApplicant,
  isBuyer,
  meId,
  isManager,
  vendors,
  today,
}: {
  detail: RequestDetail;
  isApplicant: boolean;
  isBuyer: boolean;
  meId: string;
  isManager: boolean;
  vendors: { id: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [updating, setUpdating] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [editing, setEditing] = useState<LineDto | null>(null);
  const [edit, setEdit] = useState({ partNoText: "", name: "", spec: "", qty: "", unit: "", neededBy: "", note: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const isDraft = detail.status === "DRAFT";
  const chosen = detail.lines.filter((l) => selected.has(l.id));
  const canCancelChosen = chosen.length > 0 && chosen.every((l) => canRequesterCancelLine(l.status));
  const canUpdateChosen = chosen.length > 0 && chosen.every((l) => buyerTargets(l.status).length > 0 && (!l.buyerId || l.buyerId === meId || isManager));

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function run(fn: () => Promise<unknown>, fallback: string, after?: () => void) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      after?.();
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  function openEdit(l: LineDto) {
    setEditing(l);
    setEdit({ partNoText: l.partId ? "" : l.partNo, name: l.name, spec: l.spec, qty: String(l.qty), unit: l.unit, neededBy: l.neededBy ?? "", note: l.note });
  }

  const lineName = (id: string | null) => (id ? (detail.lines.find((l) => l.id === id)?.name ?? "") : "");

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {detail.number}・{detail.title}
          </h1>
          <StatusBadge status={detail.status} label={REQUEST_STATUS_LABELS[detail.status]} />
          {detail.urgent && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-950 dark:text-red-300">急件</span>}
          <div className="ml-auto flex items-center gap-2">
            {isDraft && isApplicant && (
              <>
                <Link href={`/materials/${detail.id}/edit`} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800" data-testid="req-edit">
                  修改
                </Link>
                <button type="button" disabled={busy} onClick={() => void run(() => submitRequest(detail.id), "送出失敗")} data-testid="req-submit-draft" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                  送出給採購
                </button>
              </>
            )}
          </div>
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm text-neutral-700 dark:text-neutral-200 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-neutral-500">申請人</dt>
            <dd>{detail.applicantName}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">專案</dt>
            <dd>{detail.boardName ? `${detail.boardName}${detail.product ? `・${detail.product}` : ""}` : "一般備料"}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">希望備齊</dt>
            <dd>{detail.neededBy ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">送出時間</dt>
            <dd>{detail.submittedAt ? fmt(detail.submittedAt) : "尚未送出"}</dd>
          </div>
        </dl>
        {detail.purpose && <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-300">{detail.purpose}</p>}
      </div>

      {!isDraft && (
        <div className="flex flex-wrap items-center gap-2" data-testid="detail-bulk">
          {isApplicant && (
            <button type="button" disabled={!canCancelChosen || busy} onClick={() => setCancelOpen(true)} data-testid="detail-cancel" className="rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-600 dark:hover:bg-neutral-800">
              取消選取的明細
            </button>
          )}
          {isBuyer && (
            <>
              <button
                type="button"
                disabled={chosen.length === 0 || busy}
                onClick={() => void run(async () => { const r = await claimLines(chosen.map((l) => l.id)); setMessage(r.skipped > 0 ? `已接單 ${r.claimed} 筆;${r.skipped} 筆已有人接或已結束。` : `已接單 ${r.claimed} 筆。`); setSelected(new Set()); }, "接單失敗")}
                data-testid="detail-claim"
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-600 dark:hover:bg-neutral-800"
              >
                接單
              </button>
              <button type="button" disabled={!canUpdateChosen || busy} onClick={() => setUpdating(true)} data-testid="detail-update" className="rounded-md bg-blue-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
                更新狀態
              </button>
            </>
          )}
          <span className="text-xs text-neutral-400">勾選明細後操作。</span>
          {message && <span className="text-sm text-emerald-700 dark:text-emerald-400">{message}</span>}
        </div>
      )}
      {error && (
        <p className="text-sm text-red-600" data-testid="detail-error">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              {!isDraft && <th className="w-8 px-3 py-2" />}
              <th className="px-3 py-2 font-medium">料號 / 品名</th>
              <th className="px-3 py-2 text-right font-medium">數量</th>
              <th className="px-3 py-2 font-medium">需求日</th>
              <th className="px-3 py-2 font-medium">備料狀態</th>
              <th className="px-3 py-2 font-medium">採購</th>
              <th className="px-3 py-2 font-medium">廠商 / 採購單</th>
              <th className="px-3 py-2 font-medium">預計到貨</th>
              <th className="px-3 py-2 text-right font-medium">已到</th>
              <th className="w-20 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {detail.lines.map((l) => {
              const needed = l.neededBy ?? detail.neededBy;
              const overdue = !isLineClosed(l.status) && !!needed && needed < today;
              const late = !isLineClosed(l.status) && !!needed && !!l.etaDate && l.etaDate > needed;
              return (
                <tr key={l.id} className="border-b border-neutral-100 align-top last:border-0 dark:border-neutral-800" data-testid="detail-line">
                  {!isDraft && (
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={selected.has(l.id)} onChange={() => toggle(l.id)} aria-label={`選取 ${l.name}`} />
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <div>{l.name}</div>
                    <div className="max-w-[300px] text-xs text-neutral-500">{[l.partNo || "新料號待建", l.spec, l.note].filter(Boolean).join("・")}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {l.qty.toLocaleString()} {l.unit}
                  </td>
                  <td className={`whitespace-nowrap px-3 py-2 ${overdue ? "font-medium text-red-600" : ""}`}>
                    {needed ?? ""}
                    {overdue && <span className="ml-1 text-[10px]">逾期</span>}
                  </td>
                  <td className="px-3 py-2">
                    {isDraft ? <span className="text-xs text-neutral-400">尚未送出</span> : <StatusBadge status={l.status} label={LINE_STATUS_LABELS[l.status]} />}
                    {l.buyerNote && (l.status === "ON_HOLD" || l.status === "RETURNED" || l.status === "CANCELED") && <div className="mt-0.5 max-w-[200px] text-xs text-neutral-500">{l.buyerNote}</div>}
                  </td>
                  <td className="px-3 py-2">{l.buyerName ?? (isDraft ? "" : <span className="text-neutral-400">未接單</span>)}</td>
                  <td className="px-3 py-2">
                    {l.vendorName}
                    {l.poNo && <div className="text-xs text-neutral-500">{l.poNo}</div>}
                  </td>
                  <td className={`whitespace-nowrap px-3 py-2 ${late ? "font-medium text-amber-600" : ""}`}>
                    {l.etaDate ?? ""}
                    {late && <span className="ml-1 text-[10px]">晚於需求日</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">{l.receivedQty > 0 ? `${l.receivedQty}/${l.qty}` : ""}</td>
                  <td className="px-3 py-2 text-right">
                    {isApplicant && l.status === "RETURNED" && (
                      <button type="button" onClick={() => openEdit(l)} data-testid="detail-fix" className="text-xs font-medium text-red-600 hover:underline">
                        補資料
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!isDraft && (
        <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-testid="timeline">
          <h2 className="mb-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">進度紀錄</h2>
          {(isApplicant || isBuyer) && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => addNote(detail.id, note), "留言失敗", () => setNote(""));
              }}
              className="mb-3 flex gap-2"
            >
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="留言給對方(例如:規格改成…、交期可以提前嗎?)" className={inputClass} data-testid="note-input" />
              <button type="submit" disabled={busy || !note.trim()} data-testid="note-send" className="shrink-0 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-600 dark:hover:bg-neutral-800">
                送出
              </button>
            </form>
          )}
          <ul className="space-y-1.5 text-sm">
            {detail.events.map((e) => (
              <li key={e.id} className="flex gap-3">
                <span className="w-28 shrink-0 text-xs text-neutral-400">{fmt(e.createdAt)}</span>
                <span className="text-neutral-700 dark:text-neutral-200">
                  <span className="font-medium">{e.actorName || "系統"}</span>
                  {e.kind === "NOTE" ? ":" : "・"}
                  {e.text}
                  {e.kind !== "NOTE" && e.lineId && !e.text.includes(lineName(e.lineId)) && lineName(e.lineId) && <span className="text-neutral-400">({lineName(e.lineId)})</span>}
                </span>
              </li>
            ))}
            {detail.events.length === 0 && <li className="text-xs text-neutral-400">還沒有紀錄。</li>}
          </ul>
        </div>
      )}

      {updating && (
        <LineUpdateDialog
          open
          onOpenChange={(o) => !o && setUpdating(false)}
          targets={chosen.map((l) => ({ id: l.id, name: l.name, status: l.status, qty: l.qty, vendorId: l.vendorId, vendorName: l.vendorName, poNo: l.poNo, etaDate: l.etaDate, receivedQty: l.receivedQty }))}
          vendors={vendors}
          onDone={() => {
            setSelected(new Set());
            router.refresh();
          }}
        />
      )}

      <Modal open={cancelOpen} onOpenChange={setCancelOpen} title={`取消 ${chosen.length} 筆明細`} size="md">
        <div className="space-y-3">
          <Field label="取消原因(必填,採購會看到)">
            <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} className={inputClass} data-testid="cancel-reason" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCancelOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
              返回
            </button>
            <button
              type="button"
              disabled={busy || !cancelReason.trim()}
              onClick={() => void run(() => cancelLines(detail.id, chosen.map((l) => l.id), cancelReason), "取消失敗", () => { setCancelOpen(false); setCancelReason(""); setSelected(new Set()); })}
              data-testid="cancel-confirm"
              className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              確定取消
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title="補充資料後重新送出" size="lg">
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => resubmitLine(editing.id, { partId: editing.partId, partNoText: edit.partNoText, name: edit.name, spec: edit.spec, qty: edit.qty, unit: edit.unit, neededBy: edit.neededBy || null, note: edit.note, bomLineId: editing.bomLineId }),
                "送出失敗",
                () => setEditing(null)
              );
            }}
            className="space-y-3"
          >
            {editing.buyerNote && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">採購退回的原因:{editing.buyerNote}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="品名" required>
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={inputClass} />
              </Field>
              {!editing.partId && (
                <Field label="料號(選填)">
                  <input value={edit.partNoText} onChange={(e) => setEdit({ ...edit, partNoText: e.target.value })} className={inputClass} />
                </Field>
              )}
              <Field label="規格" className="sm:col-span-2">
                <textarea value={edit.spec} onChange={(e) => setEdit({ ...edit, spec: e.target.value })} rows={2} className={inputClass} />
              </Field>
              <Field label="數量" required>
                <input value={edit.qty} onChange={(e) => setEdit({ ...edit, qty: e.target.value })} inputMode="decimal" className={inputClass} />
              </Field>
              <Field label="單位">
                <input value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} className={inputClass} />
              </Field>
              <Field label="需求日">
                <input type="date" value={edit.neededBy} onChange={(e) => setEdit({ ...edit, neededBy: e.target.value })} className={inputClass} />
              </Field>
              <Field label="備註">
                <input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} className={inputClass} />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
                取消
              </button>
              <button type="submit" disabled={busy} data-testid="fix-save" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                重新送出
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
