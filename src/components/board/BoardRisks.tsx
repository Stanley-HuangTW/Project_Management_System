"use client";

import { useEffect, useMemo, useRef, useState, Fragment } from "react";
import type { RiskKind, RiskStatus } from "@prisma/client";
import { CircleCheck, Clock, ExternalLink, Pencil, Plus, Trash2, UserRound, Square, SquareCheck } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { PersonPicker } from "@/components/ui/PersonPicker";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import type { BoardWithData, UserOption } from "@/shared/types/board";
import { computeWbsCodes } from "@/shared/lib/wbs";
import { localeDateTimeWithWeekday, withWeekday } from "@/shared/lib/weekdayLabel";
import { DateWeekdayHint } from "@/components/ui/DateWeekdayHint";
import { describeDueAgainstItem } from "@/lib/riskDueWindow";
import { taipeiClock } from "@/lib/todoDeadline";
import { DateChangeHint } from "@/components/ui/DateChangeHint";
import { ItemTreePicker } from "./ItemTreePicker";
import {
  riskScore,
  riskBand,
  sortRisks,
  riskKindLabel,
  RISK_KIND_LABELS,
  RISK_STATUS_LABELS,
  REVIEW_TARGET_BECOME,
  REVIEW_TARGET_LABELS,
  isResolvedRiskStatus,
} from "@/shared/lib/riskRegister";
import { BomColumnFilter } from "@/components/budget/BomColumnFilter";
import { isFilterActive } from "@/lib/bomFilter";
import { RISK_COLUMNS, filterAndSortRisks, riskFilterOptions, type RiskColumnKey, type RiskFilters, type RiskSort } from "@/lib/riskTable";
import { riskEmv, summarizeEmv, resolveProbability, PROBABILITY_BY_LEVEL } from "@/lib/riskEmv";
import { WRITE_FIELD_LABELS, type WriteField } from "@/shared/lib/mantisMapping";
import { formatMoney } from "@/lib/cost";
import {
  listRisks,
  getRiskDetail,
  createRisk,
  updateRisk,
  setRiskStatus,
  requestRiskClosure,
  deleteRisk,
  type RiskRow,
  type RiskInput,
  type RiskUpdateRow,
  type RiskHistoryRow,
} from "@/lib/actions/risk";
import { WORKING_STATUSES } from "@/lib/riskWorkflow";
import { ClosureBar, HistoryPanel, ReviewerEditor, STATUS_CHIP_CLASS, UpdatesPanel } from "./RiskWorkflow";
import { RiskTodosPanel } from "./RiskTodosPanel";
import { listRiskTodos } from "@/lib/actions/riskTodo";
import type { RefCandidate } from "./RefTextarea";
import { DiscussInChatButton } from "@/components/chat/DiscussInChatButton";
import { riskKindOf } from "@/lib/chatRefs";
import { HScrollPane } from "@/components/ui/HScrollPane";
import { LinkifiedText } from "@/shared/components/ui/LinkifiedText";

const EMPTY: RiskInput = {
  kind: "RISK",
  status: "OPEN",
  title: "",
  description: "",
  probability: 3,
  impact: 3,
  costImpact: null,
  probabilityPct: null,
  mitigation: "",
  ownerId: null,
  reviewerIds: [],
  dueDate: null,
  itemId: null,
};

const TABS = [
  { key: "content", label: "內容與審核" },
  { key: "updates", label: "進度更新" },
  { key: "todos", label: "待辦事項" },
  { key: "history", label: "紀錄" },
] as const;

const LEVELS = [1, 2, 3, 4, 5];

/**
 * 風險與議題登錄簿 — the register the NUDD reviews already run on paper.
 *
 * Sorted by 機率×衝擊 with the closed entries at the bottom, so the top of
 * the list is always the thing to talk about first.
 */
export function BoardRisks({
  board,
  users,
  currentUserId,
  openRiskId = null,
  openRiskTab = null,
}: {
  board: BoardWithData;
  users: UserOption[];
  currentUserId: string;
  /** 連結帶來的:清單讀好之後直接開這一筆(找不到就只是停在清單)。 */
  openRiskId?: string | null;
  /** 連結帶來的分頁(內容與審核 / 進度更新 / 待辦事項 / 紀錄);沒帶就開「內容與審核」。 */
  openRiskTab?: string | null;
}) {
  const { notify, confirm } = useDialogs();
  const [risks, setRisks] = useState<RiskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; input: RiskInput } | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  // 表頭的欄位篩選與排序;沒指定排序時照分數高低(已結案沉底)。
  const [columnFilters, setColumnFilters] = useState<RiskFilters>({});
  const [columnSort, setColumnSort] = useState<RiskSort | null>(null);
  const today = taipeiClock(new Date()).date;
  const [source, setSource] = useState<"all" | "manual" | "mantis">("all");
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("content");
  const [detail, setDetail] = useState<{ updates: RiskUpdateRow[]; history: RiskHistoryRow[] }>({
    updates: [],
    history: [],
  });
  const editingId = editing?.id ?? null;
  // 待辦事項分頁標題上的「完成 / 共幾項」:打開一筆就先讀好,在分頁裡改動時由分頁回報。
  const [todoStats, setTodoStats] = useState<{ id: string; total: number; done: number } | null>(null);
  // 進度更新裡「#」可以引用的:這個看板的工作項(同名的加 WBS 代號分得開),以及這個看板的風險 / 議題。
  const refCandidates = useMemo<RefCandidate[]>(() => {
    const wbs = new Map<string, string>();
    for (const group of board.groups) {
      for (const [id, code] of computeWbsCodes(board.items.filter((i) => i.groupId === group.id))) wbs.set(id, code);
    }
    const nameCount = new Map<string, number>();
    for (const i of board.items) nameCount.set(i.name, (nameCount.get(i.name) ?? 0) + 1);
    const items: RefCandidate[] = board.items.map((i) => ({
      kind: "item",
      id: i.id,
      label: (nameCount.get(i.name) ?? 0) > 1 ? `${wbs.get(i.id) ?? ""} ${i.name}`.trim() : i.name,
      sub: wbs.get(i.id) ? `工作項 ${wbs.get(i.id)}` : "工作項",
    }));
    const titleCount = new Map<string, number>();
    for (const r of risks) titleCount.set(r.title, (titleCount.get(r.title) ?? 0) + 1);
    const riskRefs: RefCandidate[] = risks.map((r) => ({
      kind: "risk",
      id: r.id,
      label: (titleCount.get(r.title) ?? 0) > 1 || board.items.some((i) => i.name === r.title) ? `${r.title}(${r.kind === "ISSUE" ? "議題" : "風險"})` : r.title,
      sub: r.kind === "ISSUE" ? "議題" : "風險",
    }));
    return [...riskRefs, ...items];
  }, [board.groups, board.items, risks]);
  const pendingOpenId = useRef(openRiskId);
  const pendingOpenTab = useRef(openRiskTab);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const rows = await listRisks(board.id);
      if (!cancelled) {
        setRisks(rows);
        setLoading(false);
        const target = pendingOpenId.current ? rows.find((r) => r.id === pendingOpenId.current) : undefined;
        pendingOpenId.current = null;
        if (target) {
          setTab(TABS.find((t) => t.key === pendingOpenTab.current)?.key ?? "content");
          setDetail({ updates: [], history: [] });
          setEditing({ id: target.id, input: target });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [board.id]);

  useEffect(() => {
    if (!editingId) return;
    let cancelled = false;
    void listRiskTodos(editingId).then((rows) => {
      if (!cancelled) setTodoStats({ id: editingId, total: rows.length, done: rows.filter((t) => t.done).length });
    });
    return () => {
      cancelled = true;
    };
  }, [editingId]);

  // 打開既有的一筆時,讀它的進度更新與紀錄。
  useEffect(() => {
    if (!editingId) return;
    let cancelled = false;
    (async () => {
      const d = await getRiskDetail(editingId);
      if (!cancelled && !d.error) setDetail({ updates: d.updates, history: d.history });
    })();
    return () => {
      cancelled = true;
    };
  }, [editingId]);

  async function reload() {
    setRisks(await listRisks(board.id));
  }

  function openEditor(next: { id: string | null; input: RiskInput }, openTab: (typeof TABS)[number]["key"] = "content") {
    setTab(openTab);
    setDetail({ updates: [], history: [] });
    setEditing(next);
  }

  function closeEditor() {
    setEditing(null);
    void reload();
  }

  /** 申請結案、審核、進度更新之後:列表、這一筆的更新與紀錄一起重讀,表單上的狀態也跟著現況走。 */
  async function refreshAfterAction() {
    const rows = await listRisks(board.id);
    setRisks(rows);
    if (editingId) {
      const d = await getRiskDetail(editingId);
      if (!d.error) setDetail({ updates: d.updates, history: d.history });
      const fresh = rows.find((r) => r.id === editingId);
      if (fresh) {
        setEditing((prev) => (prev && prev.id === editingId ? { ...prev, input: { ...prev.input, status: fresh.status } } : prev));
      }
    }
  }

  async function handleSave() {
    if (!editing) return;
    setBusy(true);
    try {
      const result = editing.id
        ? await updateRisk(editing.id, editing.input)
        : await createRisk(board.id, editing.input);
      if (result.error) {
        await notify(result.error, { title: "無法儲存" });
        return;
      }
      setEditing(null);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleStatus(risk: RiskRow, status: RiskStatus) {
    setBusy(true);
    try {
      // Pending、NAI 跟結案一樣:不是直接改,是申請,要審核人全部同意才生效。
      if (status === "PENDING" || status === "NAI") {
        const what = REVIEW_TARGET_LABELS[status];
        if (risk.reviewers.length === 0) {
          await notify(`請先在「審核人」欄位指定至少一位審核人,再申請${what}。`, { title: `無法申請${what}` });
        } else if (
          await confirm(
            `申請${what}後,要由 ${risk.reviewers.map((r) => r.name).join("、")} 全部同意才會${REVIEW_TARGET_BECOME[status]}。確定申請?`,
            { title: `申請${what}`, confirmLabel: `申請${what}` }
          )
        ) {
          const asked = await requestRiskClosure(risk.id, status);
          if (asked.error) await notify(asked.error, { title: `無法申請${what}` });
        }
        await reload();
        return;
      }
      const result = await setRiskStatus(risk.id, status);
      if (result.error) await notify(result.error, { title: "無法變更狀態" });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(risk: RiskRow) {
    const ok = await confirm(`刪除「${risk.title}」?`, { title: "刪除紀錄", confirmLabel: "刪除", danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await deleteRisk(risk.id);
      if (result.error) await notify(result.error, { title: "無法刪除" });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const hasMantis = risks.some((r) => r.mantis);
  const bySource = sortRisks(risks).filter((r) => source === "all" || (source === "mantis" ? !!r.mantis : !r.mantis));
  // 有用「狀態」篩選就照挑的狀態顯示,不再受「顯示已結案」限制。
  const listed = bySource.filter((r) => showClosed || isFilterActive(columnFilters.status) || !isResolvedRiskStatus(r.status));
  const sorted = filterAndSortRisks(listed, columnFilters, columnSort);
  const filtering = Object.values(columnFilters).some(isFilterActive);
  const header = (key: RiskColumnKey, className: string, title?: string) => {
    const column = RISK_COLUMNS[key];
    return (
      <th className={`${className} whitespace-nowrap font-medium`} title={title}>
        {column.label}
        <BomColumnFilter
          colKey={key}
          label={column.label}
          kind={column.kind}
          value={columnFilters[key]}
          options={column.kind === "values" ? riskFilterOptions(key === "status" ? bySource : listed, key) : undefined}
          onChange={(next) => setColumnFilters((prev) => ({ ...prev, [key]: next }))}
          sort={columnSort?.key === key ? columnSort.dir : null}
          onSort={(dir) => setColumnSort(dir ? { key, dir } : null)}
          sortHint="空白的排最後;再按一次同一個方向就取消。"
        />
      </th>
    );
  };
  const openCount = risks.filter((r) => !isResolvedRiskStatus(r.status)).length;
  const highCount = risks.filter(
    (r) => !isResolvedRiskStatus(r.status) && riskBand(riskScore(r.probability, r.impact)).key === "critical"
  ).length;

  const emv = summarizeEmv(risks);

  // WBS 只在自己的分組樹裡唯一,所以一個分組算一次。
  const wbsByItemId = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of board.groups) {
      const groupItems = board.items.filter((i) => i.groupId === group.id);
      for (const [id, code] of computeWbsCodes(groupItems)) map.set(id, code);
    }
    return map;
  }, [board]);

  const liveRow = editing?.id ? (risks.find((r) => r.id === editing.id) ?? null) : null;

  // 選了相關工作項:列出它的起訖,並跟對策到期日比,讓人一眼看出設的期限有沒有落在那個工作項的時間內。
  const linkedItem = editing?.input.itemId ? board.items.find((i) => i.id === editing.input.itemId) : undefined;
  const linkedItemWindow = (() => {
    if (!linkedItem) return null;
    const read = (columnId: string | null) => {
      const value = columnId ? linkedItem.cellValues.find((cv) => cv.columnId === columnId)?.value : null;
      return typeof value === "string" ? value : null;
    };
    const start = read(board.ganttStartColumnId);
    const end = read(board.ganttEndColumnId);
    return { start, end, note: describeDueAgainstItem(editing?.input.dueDate ?? null, start, end) };
  })();
  // 新增時自己就是建立者;既有的看 server 算出來的權限。
  const canEditContent = !editing?.id || !!liveRow?.permissions.canEditContent;
  // Mantis 同步來的列:這一類欄位有沒有開寫回(沒開的唯讀,要到 Mantis 改);一般的風險 / 議題每個欄位都可以改。
  const mantisRow = liveRow?.mantis ?? null;
  const fieldOpen = (group: WriteField) => !mantisRow || mantisRow.writable.includes(group);

  const fieldClass =
    "w-full rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 px-2 py-1 text-sm outline-none focus:border-blue-500";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => openEditor({ id: null, input: { ...EMPTY, ownerId: currentUserId } })}
          className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus size={14} /> 新增風險 / 議題
        </button>
        <span className="text-sm text-neutral-500 dark:text-neutral-400">
          未結案 {openCount} 筆{highCount > 0 && `,其中 ${highCount} 筆極高`}
        </span>
        {hasMantis && (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            來源
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as "all" | "manual" | "mantis")}
              className="rounded border border-neutral-200 bg-white px-1 py-0.5 text-xs outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
            >
              <option value="all">全部</option>
              <option value="manual">手動建立</option>
              <option value="mantis">Mantis 同步</option>
            </select>
          </label>
        )}
        <label
          className={"flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400" + (hasMantis ? "" : " ml-auto")}
        >
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          顯示已結案
        </label>
      </div>

      {(emv.priced > 0 || emv.unpriced > 0) && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
            <span className="font-medium text-neutral-800 dark:text-neutral-100">
              風險金額合計(EMV) {formatMoney(emv.total)} 元
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              全部發生的話 {formatMoney(emv.worstCase)} 元
            </span>
            <span className="text-xs text-neutral-400 dark:text-neutral-500">
              已估金額 {emv.priced} 項
              {emv.unpriced > 0 && `,還有 ${emv.unpriced} 項沒估`}
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            EMV = 機率 × 發生時的金額,只算未結案的。這就是
            <b>應變準備金</b>該覆蓋的範圍——在預算頁的「準備金」分頁編列。
            {emv.unpriced > 0 && (
              <>
                {" "}
                <b>還有 {emv.unpriced} 項沒有填金額,沒有算進上面的數字</b>,
                所以這個合計是低估的。
              </>
            )}
          </p>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>
      ) : sorted.length === 0 && !filtering ? (
        <p className="rounded-md border border-dashed border-neutral-200 dark:border-neutral-700 py-10 text-center text-sm text-neutral-400 dark:text-neutral-500">
          還沒有紀錄。NUDD 會議上談到的風險與議題,記在這裡才追得下去。
        </p>
      ) : (
<>
        {(filtering || columnSort) && (
          <p data-risk-filter-summary className="flex items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400">
            {filtering && <span>篩選中:顯示 {sorted.length} 筆</span>}
            {columnSort && <span>依「{RISK_COLUMNS[columnSort.key].label}」{columnSort.dir === "asc" ? "升冪" : "降冪"}排序</span>}
            <button
              type="button"
              onClick={() => {
                setColumnFilters({});
                setColumnSort(null);
              }}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              清除篩選與排序
            </button>
          </p>
        )}
<HScrollPane className="rounded-md border border-neutral-200 dark:border-neutral-700">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-neutral-50 dark:bg-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
              <tr>
                {header("kind", "px-3 py-2 text-left")}
                {header("title", "px-3 py-2 text-left")}
                {header("probability", "px-2 py-2 text-center")}
                {header("impact", "px-2 py-2 text-center")}
                {header("score", "px-2 py-2 text-center")}
                {header("cost", "px-2 py-2 text-right")}
                {header("emv", "px-2 py-2 text-right")}
                {header("mitigation", "px-3 py-2 text-left")}
                {header("owner", "px-3 py-2 text-left")}
                {header("reviewers", "px-3 py-2 text-left", "結案或轉 Pending / NAI 要審查人全部同意:綠色打勾 = 已簽核,時鐘 = 還沒簽")}
                {header("due", "px-3 py-2 text-left")}
                {header("status", "px-3 py-2 text-left")}
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
              {sorted.map((risk) => {
                const score = riskScore(risk.probability, risk.impact);
                const band = riskBand(score);
                return (
                  <Fragment key={risk.id}>
                  <tr
                    // 點到這一列任何地方就打開(能改的人直接編輯,不能改的檢視);列裡面的連結、狀態選單、按鈕各做各的事,不連帶打開。
                    onClick={() => openEditor({ id: risk.id, input: risk })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) {
                        // 不擋的話,焦點移進視窗後這個 Enter 的 keypress 會按下視窗的第一顆按鈕(關閉),視窗一開就關。
                        e.preventDefault();
                        openEditor({ id: risk.id, input: risk });
                      }
                    }}
                    tabIndex={0}
                    data-risk-row={risk.id}
                    className={`${isResolvedRiskStatus(risk.status) ? "opacity-50" : ""} ${risk.todos.length > 0 ? "!border-b-0" : ""} cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800`}
                  >
                    <td className="px-3 py-2 text-neutral-500 dark:text-neutral-400">
                      {riskKindLabel({ kind: risk.kind, mantisId: risk.mantis?.id ?? null })}
                    </td>
                    <td className="max-w-[280px] px-3 py-2">
                      <p className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-100">
                        {risk.mantis && (
                          <a
                            href={risk.mantis.url ?? undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300"
                            title={"在 Mantis 開啟 #" + risk.mantis.id + (risk.mantis.status ? "(Mantis 狀態:" + risk.mantis.status + ")" : "")}
                          >
                            Mantis #{risk.mantis.id} <ExternalLink size={10} />
                          </a>
                        )}
                        <span className="truncate">{risk.title}</span>
                      </p>
                      {(risk.description || risk.itemName) && (
                        <p className="truncate text-xs text-neutral-400 dark:text-neutral-500">
                          {risk.itemName ? `↳ ${risk.itemName}・` : ""}
                          {risk.description}
                        </p>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center text-neutral-600 dark:text-neutral-300">{risk.probability}</td>
                    <td className="px-2 py-2 text-center text-neutral-600 dark:text-neutral-300">{risk.impact}</td>
                    <td className="px-2 py-2 text-center">
                      <span
                        className="inline-block min-w-[2.5rem] rounded px-1.5 py-0.5 text-xs font-medium text-white"
                        style={{ backgroundColor: band.color }}
                        title={`${band.label}(${score})`}
                      >
                        {score}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-neutral-600 dark:text-neutral-300">
                      {risk.costImpact === null ? "—" : formatMoney(risk.costImpact)}
                    </td>
                    <td
                      className="px-2 py-2 text-right tabular-nums font-medium text-neutral-800 dark:text-neutral-100"
                      title={
                        risk.costImpact === null
                          ? "沒有金額就算不出 EMV"
                          : `${Math.round(resolveProbability(risk) * 100)}% × ${formatMoney(risk.costImpact)}`
                      }
                    >
                      {riskEmv(risk) === null ? "—" : formatMoney(riskEmv(risk)!)}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2 text-neutral-600 dark:text-neutral-300">
                      {risk.mitigation || <span className="text-neutral-300 dark:text-neutral-600">—</span>}
                    </td>
                    <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">{risk.ownerName ?? "—"}</td>
                    <td className="px-3 py-2" data-risk-reviewers={risk.id}>
                      {risk.reviewers.length === 0 ? (
                        <span className="text-neutral-400 dark:text-neutral-500">—</span>
                      ) : (
                        <span className="flex flex-col gap-0.5">
                          {risk.reviewers.map((r) => {
                            const reviewing = risk.status === "PENDING_REVIEW";
                            const signed = r.approvedAt !== null;
                            return (
                              <span
                                key={r.userId}
                                data-reviewer-state={signed ? "approved" : reviewing ? "waiting" : "idle"}
                                title={
                                  signed
                                    ? `${r.name} 已簽核(${withWeekday(r.approvedAt!.slice(0, 10))})`
                                    : reviewing
                                      ? `${r.name} 還沒簽核`
                                      : `${r.name}(審查人;申請結案後才需要簽核)`
                                }
                                className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-neutral-600 dark:text-neutral-300"
                              >
                                {signed ? (
                                  <CircleCheck size={13} className="shrink-0 text-green-600 dark:text-green-400" />
                                ) : reviewing ? (
                                  <Clock size={13} className="shrink-0 text-amber-500 dark:text-amber-400" />
                                ) : (
                                  <UserRound size={13} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
                                )}
                                {r.name}
                              </span>
                            );
                          })}
                        </span>
                      )}
                    </td>
                    <td
                      className={
                        risk.dueDate && risk.dueDate <= today && !isResolvedRiskStatus(risk.status)
                          ? "whitespace-nowrap px-3 py-2 font-medium text-red-600 dark:text-red-400"
                          : "whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300"
                      }
                      title={risk.dueDate && risk.dueDate <= today && !isResolvedRiskStatus(risk.status) ? "已到期,還沒結案" : undefined}
                    >
                      {risk.dueDate ? withWeekday(risk.dueDate) : "—"}
                    </td>
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      {risk.permissions.canSetWorkingStatus ? (
                        <select
                          value={risk.status}
                          disabled={busy}
                          onChange={(e) => handleStatus(risk, e.target.value as RiskStatus)}
                          className="rounded border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-1 py-0.5 text-xs outline-none focus:border-blue-500"
                        >
                          {WORKING_STATUSES.map((key) => (
                            <option key={key} value={key}>
                              {RISK_STATUS_LABELS[key]}
                            </option>
                          ))}
                          {risk.permissions.canRequestClosure && (
                            <>
                              <option value="PENDING">Pending(要審核人同意)</option>
                              <option value="NAI">NAI(要審核人同意)</option>
                            </>
                          )}
                        </select>
                      ) : (
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_CHIP_CLASS[risk.status]}`}>
                            {RISK_STATUS_LABELS[risk.status]}
                            {risk.status === "PENDING_REVIEW" &&
                              ` ${risk.reviewers.filter((r) => r.approvedAt).length}/${risk.reviewers.length}${
                                risk.requestedStatus === "PENDING" || risk.requestedStatus === "NAI"
                                  ? `(申請 ${RISK_STATUS_LABELS[risk.requestedStatus]})`
                                  : ""
                              }`}
                          </span>
                          {risk.permissions.canReview && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-200">
                              等你審核
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openEditor({ id: risk.id, input: risk })}
                        className="rounded p-1 text-neutral-400 dark:text-neutral-500 hover:text-blue-600"
                        aria-label={risk.permissions.canEditContent ? "編輯" : "檢視"}
                        title={risk.permissions.canEditContent ? "編輯" : "檢視、寫進度更新"}
                      >
                        <Pencil size={13} />
                      </button>
                      {risk.permissions.canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(risk)}
                          className="rounded p-1 text-neutral-400 dark:text-neutral-500 hover:text-red-600"
                          aria-label="刪除"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                  {risk.todos.length > 0 && (
                    <tr
                      data-risk-row-todos={risk.id}
                      // 這一列接在上面那一筆下面:不畫分隔線;點了直接開「待辦事項」分頁。
                      onClick={() => openEditor({ id: risk.id, input: risk }, "todos")}
                      className={`${isResolvedRiskStatus(risk.status) ? "opacity-50" : ""} cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800`}
                    >
                      <td />
                      <td colSpan={12} className="px-3 pb-2 pt-0">
                        <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
                          待辦事項 {risk.todos.filter((t) => t.done).length} / {risk.todos.length} 已完成
                        </p>
                        <ul className="mt-0.5 space-y-0.5">
                          {risk.todos.map((t) => (
                            <li key={t.id} data-risk-row-todo={t.id} className="flex items-baseline gap-2 text-xs">
                              {t.done ? (
                                <SquareCheck size={12} aria-label="已完成" className="shrink-0 translate-y-0.5 text-green-600 dark:text-green-400" />
                              ) : (
                                <Square size={12} aria-label="未完成" className="shrink-0 translate-y-0.5 text-neutral-400 dark:text-neutral-500" />
                              )}
                              <span className={t.done ? "text-neutral-400 line-through dark:text-neutral-500" : "text-neutral-700 dark:text-neutral-200"}>
                                {t.text}
                              </span>
                              {t.assigneeName && <span className="shrink-0 text-neutral-500 dark:text-neutral-400">{t.assigneeName}</span>}
                              {t.unitLabels.length > 0 && (
                                <span data-todo-row-units className="shrink-0 text-neutral-500 dark:text-neutral-400">
                                  協作:{t.unitLabels.join("、")}
                                </span>
                              )}
                              {t.dueDate && (
                                <span
                                  className={
                                    "shrink-0 " +
                                    (!t.done && t.dueDate <= today ? "font-medium text-red-600 dark:text-red-400" : "text-neutral-400 dark:text-neutral-500")
                                  }
                                >
                                  期限 {withWeekday(t.dueDate)}
                                </span>
                              )}
                              <span data-todo-created className="shrink-0 text-[11px] text-neutral-400 dark:text-neutral-500">
                                建立 {localeDateTimeWithWeekday(t.createdAt)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={13} className="px-3 py-6 text-center text-sm text-neutral-400 dark:text-neutral-500">
                    沒有符合篩選條件的紀錄
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </HScrollPane>
        </>
      )}

      <Modal
        open={!!editing}
        onOpenChange={(open) => !open && closeEditor()}
        title={editing?.id ? "編輯風險 / 議題" : "新增風險 / 議題"}
        size="lg"
      >
        {editing && (
          <div className="space-y-3">
            {liveRow && (
              <div className="flex gap-1 border-b border-neutral-200 dark:border-neutral-700 text-sm">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`-mb-px border-b-2 px-3 py-1.5 ${
                      tab === t.key
                        ? "border-blue-600 font-medium text-blue-700 dark:text-blue-300"
                        : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100"
                    }`}
                  >
                    {t.label}
                    {t.key === "updates" && detail.updates.length > 0 && `(${detail.updates.length})`}
                    {t.key === "todos" && todoStats?.id === liveRow.id && todoStats.total > 0 && (
                      <span data-todo-tab-count title={`共 ${todoStats.total} 項,已完成 ${todoStats.done} 項`}>
                        ({todoStats.done}/{todoStats.total})
                      </span>
                    )}
                  </button>
                ))}
                <div className="ml-auto self-center pb-1">
                  <DiscussInChatButton boardId={board.id} kind={riskKindOf({ kind: liveRow.kind, mantisId: liveRow.mantis?.id ?? null })} id={liveRow.id} tab={tab} />
                </div>
              </div>
            )}

            {liveRow && tab === "updates" && (
              <UpdatesPanel
                riskId={liveRow.id}
                boardId={board.id}
                canPost={liveRow.permissions.canPostUpdate}
                updates={detail.updates}
                users={users}
                candidates={refCandidates.filter((c) => !(c.kind === "risk" && c.id === liveRow.id))}
                onChanged={refreshAfterAction}
              />
            )}
            {liveRow && tab === "todos" && (
              <RiskTodosPanel boardId={board.id} riskId={liveRow.id} onStats={(s) => setTodoStats({ id: liveRow.id, ...s })} />
            )}
            {liveRow && tab === "history" && <HistoryPanel history={detail.history} />}

            {(!liveRow || tab === "content") && (
            <>
            {liveRow?.mantis && (
              <div className="rounded-md bg-indigo-50 px-3 py-2 text-xs text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
                <p className="mb-0.5 font-medium">
                  從 Mantis 同步:
                  <a
                    href={liveRow.mantis.url ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-1 inline-flex items-center gap-0.5 underline"
                  >
                    #{liveRow.mantis.id} <ExternalLink size={10} />
                  </a>
                </p>
                <p>
                  Mantis 狀態 {liveRow.mantis.status ?? "—"}・處理人 {liveRow.mantis.handler ?? "—"}
                  {liveRow.mantis.updatedAt ? "・更新於 " + localeDateTimeWithWeekday(liveRow.mantis.updatedAt) : ""}
                </p>
                <p className="mt-0.5 text-indigo-700 dark:text-indigo-300">
                  {liveRow.mantis.writable.length > 0
                    ? `這個連線已開啟寫回 Mantis(${liveRow.mantis.writable.map((f) => WRITE_FIELD_LABELS[f]).join("、")}):在這裡修改、按儲存會馬上寫進 Mantis,Mantis 拒絕就整筆不存;沒開放的欄位請到 Mantis 修改。進度更新可以在這裡寫。`
                    : "內容與狀態以 Mantis 為準,這裡唯讀(下一次同步會蓋回來),要修改請到 Mantis。進度更新可以在這裡寫。"}
                </p>
              </div>
            )}
            {liveRow && <ClosureBar risk={liveRow} onChanged={refreshAfterAction} />}
            <fieldset disabled={!canEditContent} className="m-0 min-w-0 space-y-3 border-0 p-0">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">類型</span>
                <select
                  value={editing.input.kind}
                  disabled={!!mantisRow}
                  onChange={(e) =>
                    setEditing({ ...editing, input: { ...editing.input, kind: e.target.value as RiskKind } })
                  }
                  className={fieldClass}
                >
                  {(Object.keys(RISK_KIND_LABELS) as RiskKind[]).map((key) => (
                    <option key={key} value={key}>
                      {RISK_KIND_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">狀態</span>
                <select
                  value={editing.input.status}
                  disabled={editing.input.status === "PENDING_REVIEW" || !fieldOpen("status")}
                  onChange={(e) =>
                    setEditing({ ...editing, input: { ...editing.input, status: e.target.value as RiskStatus } })
                  }
                  className={fieldClass}
                  title="結案要由負責人申請、審核人全部同意"
                >
                  {!WORKING_STATUSES.includes(editing.input.status) && (
                    <option value={editing.input.status}>{RISK_STATUS_LABELS[editing.input.status]}</option>
                  )}
                  {WORKING_STATUSES.map((key) => (
                    <option key={key} value={key}>
                      {RISK_STATUS_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">標題</span>
              <input
                value={editing.input.title}
                disabled={!fieldOpen("content")}
                onChange={(e) => setEditing({ ...editing, input: { ...editing.input, title: e.target.value } })}
                placeholder="例如:主控板 MCU 交期可能延到 12 週"
                className={fieldClass}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">說明</span>
              <textarea
                value={editing.input.description}
                disabled={!fieldOpen("content") || !!mantisRow?.descriptionTruncated}
                title={mantisRow?.descriptionTruncated ? "說明很長,本系統只存了前面一段,請到 Mantis 修改" : undefined}
                onChange={(e) => setEditing({ ...editing, input: { ...editing.input, description: e.target.value } })}
                rows={2}
                className={fieldClass}
              />
              {mantisRow?.notes && (
                <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md bg-neutral-50 px-2 py-1 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                  <LinkifiedText text={mantisRow.notes} />
                </pre>
              )}
            </label>

            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">機率(1-5)</span>
                <select
                  value={editing.input.probability}
                  disabled={!!mantisRow}
                  title={mantisRow ? "Mantis 的問題是已經發生的事,機率固定最高" : undefined}
                  onChange={(e) =>
                    setEditing({ ...editing, input: { ...editing.input, probability: Number(e.target.value) } })
                  }
                  className={fieldClass}
                >
                  {LEVELS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">衝擊(1-5)</span>
                <select
                  value={editing.input.impact}
                  disabled={!fieldOpen("severity")}
                  title={mantisRow ? "對應 Mantis 的嚴重度(對應表在系統設定的 Mantis 卡片)" : undefined}
                  onChange={(e) =>
                    setEditing({ ...editing, input: { ...editing.input, impact: Number(e.target.value) } })
                  }
                  className={fieldClass}
                >
                  {LEVELS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">
                  發生的話要多少錢(元)
                </span>
                <input
                  type="number"
                  min={0}
                  value={editing.input.costImpact ?? ""}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      input: {
                        ...editing.input,
                        costImpact: e.target.value === "" ? null : Number(e.target.value),
                      },
                    })
                  }
                  placeholder="留空表示還沒估"
                  className="w-full rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 px-2 py-1 text-sm outline-none focus:border-blue-500"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">
                  機率 %(選填)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editing.input.probabilityPct ?? ""}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      input: {
                        ...editing.input,
                        probabilityPct: e.target.value === "" ? null : Number(e.target.value),
                      },
                    })
                  }
                  placeholder={`留空則用「${editing.input.probability}」= ${PROBABILITY_BY_LEVEL[editing.input.probability] ?? 50}%`}
                  className="w-full rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 px-2 py-1 text-sm outline-none focus:border-blue-500"
                />
              </label>
              {mantisRow && (
                <label className="block">
                  <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">Mantis 優先權</span>
                  <select
                    value={editing.input.mantisPriorityId ?? ""}
                    disabled={!fieldOpen("severity") || mantisRow.priorityOptions.length === 0}
                    onChange={(e) =>
                      setEditing({ ...editing, input: { ...editing.input, mantisPriorityId: e.target.value ? Number(e.target.value) : null } })
                    }
                    className={fieldClass}
                  >
                    {editing.input.mantisPriorityId == null && <option value="">—</option>}
                    {mantisRow.priorityOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.text}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div>
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">分數</span>
                <div
                  className="rounded-md px-2 py-1 text-center text-sm font-medium text-white"
                  style={{
                    backgroundColor: riskBand(riskScore(editing.input.probability, editing.input.impact)).color,
                  }}
                >
                  {riskScore(editing.input.probability, editing.input.impact)}
                  {" "}
                  {riskBand(riskScore(editing.input.probability, editing.input.impact)).label}
                </div>
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">
                對策與驗收標準(由指派的人寫給負責人)
              </span>
              <textarea
                value={editing.input.mitigation}
                onChange={(e) => setEditing({ ...editing, input: { ...editing.input, mitigation: e.target.value } })}
                rows={3}
                placeholder="要做什麼、測試標準與需求、做到什麼程度才算解除"
                className={fieldClass}
              />
            </label>

            {/* 對策到期日改了多少:放在這一列的上方、整列寬,不要塞進窄欄裡把同列的欄位擠歪。 */}
            {editing.id && (
              <DateChangeHint
                label="對策到期日"
                saved={risks.find((r) => r.id === editing.id)?.dueDate ?? null}
                current={editing.input.dueDate}
                className="!mb-0"
              />
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">負責人</span>
                <div
                  className={`rounded-md border border-neutral-300 dark:border-neutral-600 ${fieldOpen("handler") ? "" : "pointer-events-none opacity-50"}`}
                  aria-disabled={!fieldOpen("handler")}
                >
                  <PersonPicker
                    users={users.filter((u) => !u.isResource)}
                    selectedId={editing.input.ownerId ?? null}
                    placeholder="未指定"
                    unassignedLabel="未指定"
                    onSelect={(ownerId) => setEditing({ ...editing, input: { ...editing.input, ownerId } })}
                  />
                </div>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">對策到期日</span>
                <input
                  type="date"
                  value={editing.input.dueDate ?? ""}
                  disabled={!fieldOpen("content")}
                  onChange={(e) =>
                    setEditing({ ...editing, input: { ...editing.input, dueDate: e.target.value || null } })
                  }
                  className={fieldClass}
                />
                <DateWeekdayHint value={editing.input.dueDate} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">相關工作項</span>
                <div className={mantisRow ? "pointer-events-none opacity-50" : ""} aria-disabled={!!mantisRow} title={mantisRow ? "Mantis 同步來的問題固定掛在 ISSUE 工作項底下" : undefined}>
                <ItemTreePicker
                  items={board.items}
                  wbsByItemId={wbsByItemId}
                  value={editing.input.itemId ?? ""}
                  onChange={(id) =>
                    setEditing({ ...editing, input: { ...editing.input, itemId: id || null } })
                  }
                  className={`${fieldClass} flex items-center justify-between gap-1`}
                />
                </div>
              </label>
            </div>

            {linkedItemWindow && (
              <div
                data-risk-item-window
                className="rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
              >
                <p className="text-neutral-600 dark:text-neutral-300">
                  工作項的時間:
                  <span className="tabular-nums">
                    {linkedItemWindow.start ? withWeekday(linkedItemWindow.start) : "未設定"} ~{" "}
                    {linkedItemWindow.end ? withWeekday(linkedItemWindow.end) : "未設定"}
                  </span>
                </p>
                <p
                  className={
                    linkedItemWindow.note.tone === "warn"
                      ? "mt-0.5 text-amber-700 dark:text-amber-300"
                      : linkedItemWindow.note.tone === "ok"
                        ? "mt-0.5 text-green-700 dark:text-green-400"
                        : "mt-0.5 text-neutral-500 dark:text-neutral-400"
                  }
                >
                  {linkedItemWindow.note.tone === "warn" ? "⚠ " : linkedItemWindow.note.tone === "ok" ? "✓ " : ""}
                  {linkedItemWindow.note.text}
                </p>
              </div>
            )}

            <div>
              <span className="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">
                審核人(申請結案後,每一位都同意才算解除)
              </span>
              <ReviewerEditor
                users={users}
                value={editing.input.reviewerIds}
                onChange={(reviewerIds) => setEditing({ ...editing, input: { ...editing.input, reviewerIds } })}
              />
              {editing.input.status === "PENDING_REVIEW" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  待審核中不能更換審核人,要換請先撤回申請結案。
                </p>
              )}
            </div>
            </fieldset>

            {liveRow?.createdByName && (
              <p className="text-xs text-neutral-400 dark:text-neutral-500">
                建立者:{liveRow.createdByName}・{localeDateTimeWithWeekday(liveRow.createdAt)}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeEditor}
                className="rounded-md border border-neutral-300 dark:border-neutral-600 px-3 py-1.5 text-sm text-neutral-700 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              >
                {canEditContent ? "取消" : "關閉"}
              </button>
              {canEditContent && (
                <button
                  type="button"
                  disabled={busy || !editing.input.title.trim()}
                  onClick={handleSave}
                  className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  儲存
                </button>
              )}
            </div>
            </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
