"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { actionErrorMessage } from "@/shared/lib/userError";
import { assignLines, claimLines } from "@/systems/materials/actions/queue";
import { LINE_STATUSES, LINE_STATUS_LABELS, type LineStatus } from "@/systems/materials/lib/materialsFlow";
import type { QueueRow } from "@/systems/materials/lib/requestsServer";
import { LineUpdateDialog } from "@/systems/materials/components/LineUpdateDialog";
import { StatusBadge, inputClass } from "@/systems/materials/components/materialsUi";

type Props = {
  rows: QueueRow[];
  vendors: { id: string; name: string }[];
  buyers: { id: string; name: string }[];
  meId: string;
  isManager: boolean;
  includeClosed: boolean;
};

/** 採購佇列:每一筆備料明細一列。篩選在瀏覽器裡做;勾選之後可以批次接單、更新狀態、指派(物料管理)。 */
export function QueueTable({ rows, vendors, buyers, meId, isManager, includeClosed }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<LineStatus | "">("");
  const [owner, setOwner] = useState<"" | "mine" | "none">("");
  const [project, setProject] = useState("");
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [updating, setUpdating] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [assignTo, setAssignTo] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const projects = useMemo(() => [...new Set(rows.map((r) => r.boardName).filter((n): n is string => !!n))].sort(), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (status && r.status !== status) return false;
      if (owner === "mine" && r.buyerId !== meId) return false;
      if (owner === "none" && r.buyerId) return false;
      if (project && (r.boardName ?? "") !== project) return false;
      if (onlyUrgent && !r.urgent) return false;
      if (onlyOverdue && !r.overdue) return false;
      if (!q) return true;
      return [r.requestNo, r.requestTitle, r.partNo, r.name, r.spec, r.applicantName, r.vendorName, r.poNo].some((s) => s.toLowerCase().includes(q));
    });
  }, [rows, query, status, owner, project, onlyUrgent, onlyOverdue, meId]);

  const chosen = filtered.filter((r) => selected.has(r.id));
  const allChecked = filtered.length > 0 && filtered.every((r) => selected.has(r.id));

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function claim() {
    setError(null);
    setMessage(null);
    try {
      const r = await claimLines(chosen.map((c) => c.id));
      setMessage(r.skipped > 0 ? `已接單 ${r.claimed} 筆;${r.skipped} 筆已有人接或已結束,略過。` : `已接單 ${r.claimed} 筆。`);
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "接單失敗"));
    }
  }

  async function assign() {
    if (!assignTo) return;
    setError(null);
    try {
      await assignLines(chosen.map((c) => c.id), assignTo);
      setAssigning(false);
      setAssignTo("");
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "指派失敗"));
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2 top-2 text-neutral-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋單號、料號、品名、申請人、廠商…" data-testid="queue-search" className={`${inputClass} w-72 pl-7`} />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value as LineStatus | "")} className={`${inputClass} w-36`} aria-label="狀態" data-testid="queue-status">
          <option value="">{includeClosed ? "全部狀態" : "全部未結束"}</option>
          {LINE_STATUSES.filter((s) => includeClosed || (s !== "RECEIVED" && s !== "CANCELED")).map((s) => (
            <option key={s} value={s}>
              {LINE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select value={owner} onChange={(e) => setOwner(e.target.value as "" | "mine" | "none")} className={`${inputClass} w-32`} aria-label="採購">
          <option value="">所有採購</option>
          <option value="mine">我接的</option>
          <option value="none">還沒人接</option>
        </select>
        <select value={project} onChange={(e) => setProject(e.target.value)} className={`${inputClass} w-40`} aria-label="專案">
          <option value="">全部專案</option>
          {projects.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
          <input type="checkbox" checked={onlyUrgent} onChange={(e) => setOnlyUrgent(e.target.checked)} /> 急件
        </label>
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
          <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} /> 逾期
        </label>
        <Link href={includeClosed ? "/materials/queue" : "/materials/queue?closed=1"} className="text-xs text-blue-600 hover:underline">
          {includeClosed ? "只看未結束" : "含已結束"}
        </Link>
        <span className="text-xs text-neutral-400">共 {filtered.length} 筆</span>
      </div>

      <div className="mb-3 flex min-h-8 flex-wrap items-center gap-2" data-testid="queue-bulk">
        {chosen.length > 0 ? (
          <>
            <span className="text-sm text-neutral-700 dark:text-neutral-200">已選 {chosen.length} 筆</span>
            <button type="button" onClick={() => void claim()} data-testid="queue-claim" className="rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800">
              接單
            </button>
            <button type="button" onClick={() => setUpdating(true)} data-testid="queue-update" className="rounded-md bg-blue-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-blue-700">
              更新狀態
            </button>
            {isManager && (
              <button type="button" onClick={() => setAssigning(true)} data-testid="queue-assign" className="rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800">
                指派給…
              </button>
            )}
            <button type="button" onClick={() => setSelected(new Set())} className="text-xs text-neutral-500 hover:underline">
              取消選取
            </button>
          </>
        ) : (
          <span className="text-xs text-neutral-400">勾選明細後可以批次接單、更新狀態{isManager ? "、指派" : ""}。</span>
        )}
        {message && <span className="text-sm text-emerald-700 dark:text-emerald-400">{message}</span>}
        {error && <span className="text-sm text-red-600" data-testid="queue-error">{error}</span>}
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              <th className="w-8 px-3 py-2">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={(e) => setSelected(e.target.checked ? new Set(filtered.map((r) => r.id)) : new Set())}
                  aria-label="全選"
                />
              </th>
              <th className="px-3 py-2 font-medium">申請單</th>
              <th className="px-3 py-2 font-medium">料號 / 品名</th>
              <th className="px-3 py-2 text-right font-medium">數量</th>
              <th className="px-3 py-2 font-medium">需求日</th>
              <th className="px-3 py-2 font-medium">狀態</th>
              <th className="px-3 py-2 font-medium">採購</th>
              <th className="px-3 py-2 font-medium">廠商 / 採購單</th>
              <th className="px-3 py-2 font-medium">預計到貨</th>
              <th className="px-3 py-2 text-right font-medium">已到</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className="border-b border-neutral-100 last:border-0 dark:border-neutral-800" data-testid="queue-row">
                <td className="px-3 py-2">
                  <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`選取 ${r.name}`} />
                </td>
                <td className="px-3 py-2">
                  <Link href={`/materials/${r.requestId}`} className="font-medium text-blue-600 hover:underline">
                    {r.requestNo}
                  </Link>
                  {r.urgent && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] text-red-700 dark:bg-red-950 dark:text-red-300">急</span>}
                  <div className="max-w-[200px] truncate text-xs text-neutral-500" title={r.requestTitle}>
                    {r.applicantName}・{r.boardName ?? "一般備料"}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <div>{r.name}</div>
                  <div className="max-w-[260px] truncate text-xs text-neutral-500" title={r.spec}>
                    {[r.partNo || "新料號待建", r.spec].filter(Boolean).join("・")}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {r.qty.toLocaleString()} {r.unit}
                </td>
                <td className={`whitespace-nowrap px-3 py-2 ${r.overdue ? "font-medium text-red-600" : ""}`}>
                  {r.neededBy ?? ""}
                  {r.overdue && <span className="ml-1 text-[10px]">逾期</span>}
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={r.status} label={LINE_STATUS_LABELS[r.status]} />
                  {r.buyerNote && (r.status === "ON_HOLD" || r.status === "RETURNED") && (
                    <div className="max-w-[160px] truncate text-xs text-neutral-500" title={r.buyerNote}>
                      {r.buyerNote}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2">{r.buyerName ?? <span className="text-neutral-400">未接單</span>}</td>
                <td className="px-3 py-2">
                  {r.vendorName}
                  {r.poNo && <div className="text-xs text-neutral-500">{r.poNo}</div>}
                </td>
                <td className={`whitespace-nowrap px-3 py-2 ${r.late ? "font-medium text-amber-600" : ""}`}>
                  {r.etaDate ?? ""}
                  {r.late && <span className="ml-1 text-[10px]">晚於需求日</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">{r.receivedQty > 0 ? `${r.receivedQty}/${r.qty}` : ""}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-8 text-center text-sm text-neutral-400">
                  {rows.length === 0 ? "目前沒有備料申請。" : "沒有符合的明細。"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {updating && (
        <LineUpdateDialog
          open
          onOpenChange={(o) => !o && setUpdating(false)}
          targets={chosen.map((c) => ({ id: c.id, name: c.name, status: c.status, qty: c.qty, vendorId: c.vendorId, vendorName: c.vendorName, poNo: c.poNo, etaDate: c.etaDate, receivedQty: c.receivedQty }))}
          vendors={vendors}
          onDone={() => {
            setSelected(new Set());
            router.refresh();
          }}
        />
      )}

      <Modal open={assigning} onOpenChange={setAssigning} title={`指派 ${chosen.length} 筆給…`} size="md">
        <div className="space-y-3">
          <SearchableSelect options={buyers.map((b) => ({ value: b.id, label: b.name }))} value={assignTo} onChange={setAssignTo} placeholder="選擇採購" />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssigning(false)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
              取消
            </button>
            <button type="button" onClick={() => void assign()} disabled={!assignTo} data-testid="assign-save" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
              指派
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
