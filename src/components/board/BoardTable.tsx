"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  horizontalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Search, Target, Trash2 } from "lucide-react";
import { getStatusOptions } from "@/shared/types/column";
import { classifyStatusOption, completedAtOf, type ItemDetailTab, type ItemEventSummary } from "@/shared/lib/itemEvents";
import type { BoardWithData, ColumnData, ItemData, UserOption } from "@/shared/types/board";
import type { Holiday, UserRole } from "@prisma/client";
import { canManageStructure } from "@/shared/lib/permissions";
import { toggleRowSelection } from "@/lib/rowSelection";
import { computeVisibleItemIds, type ActiveFilter } from "@/lib/filter";
import { computeAncestorIds, computeWbsCodes } from "@/shared/lib/wbs";
import { autoFitCap, fitNameColumnWidth } from "@/lib/nameColumnFit";
import { createTextMeasurer } from "./textMeasure";
import { resolveLockedScheduleFields } from "@/lib/predecessorLink";
import { computeRolledUpDateRange, manualScheduleHint as buildManualScheduleHint } from "@/lib/gantt";
import { resolveItemNameColor, resolveStatusColumn } from "@/lib/dashboard";
import { resolvePredLamps } from "@/lib/predLamp";
import { BulkEditBar } from "./BulkEditBar";
import { BulkStructureActions } from "./BulkStructureActions";
import { GroupSection } from "./GroupSection";
import { FilterBar } from "./FilterBar";
import { SavedViewBar } from "./SavedViewBar";
import { UndoRedoButtons } from "./UndoRedoButtons";
import { useCellRangeSelection } from "./useCellRangeSelection";
import { usePasteIntoRange } from "./usePasteIntoRange";
import { ItemDetailModal } from "./ItemDetailModal";
import { ItemEventsProvider } from "./ItemEventsContext";
import { ItemProtoUnitsProvider, type ProtoUnitsData } from "./ItemProtoUnitsContext";
import { useRowHoverFrame } from "./useRowHoverFrame";
import { EVENT_COLUMN_LABELS, PROTO_COLUMN_LABEL } from "./gridTemplate";
import { RowMenu, RowMenuItem } from "@/components/ui/RowMenu";
import {
  gridTemplate,
  frozenPaneWidth,
  DEFAULT_NAME_COLUMN_WIDTH,
  MIN_NAME_COLUMN_WIDTH,
  MAX_NAME_COLUMN_WIDTH,
  AUTO_FIT_MAX_NAME_COLUMN_WIDTH,
} from "./gridTemplate";
import { createGroup, reorderGroups } from "@/lib/actions/group";
import { deleteColumn, setProgressColumn, reorderColumns } from "@/lib/actions/column";

// input padding + 升降階 / 上下移(滑過才顯示但一直佔位)+ 留言 / 更新記錄 / 指派 / 新增子項目 / 下方插入 / 更多操作 icons
// + gaps + measurement margin。2026-11-16 加了上下移與兩個新增按鈕後實測少 104px。
const NAME_CELL_CHROME_WIDTH = 286;

function SortableColumnHeader({
  col,
  canEditStructure,
  isProgressColumn,
  onSetProgressColumn,
  onDelete,
}: {
  col: ColumnData;
  canEditStructure: boolean;
  isProgressColumn: boolean;
  onSetProgressColumn: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: col.id,
    disabled: !canEditStructure,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between border-r border-neutral-200 dark:border-neutral-700 px-1"
    >
      <span className="flex min-w-0 items-center gap-1">
        {canEditStructure && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            className="shrink-0 cursor-grab text-neutral-300 dark:text-neutral-600 hover:text-neutral-500 dark:hover:text-neutral-400"
          >
            <GripVertical size={12} />
          </button>
        )}
        <span className="truncate">{col.name}</span>
      </span>
      {canEditStructure && (
        <RowMenu>
          {col.type === "NUMBER" && (
            <RowMenuItem onSelect={onSetProgressColumn}>
              <span className="flex items-center gap-2">
                <Target size={14} />
                {isProgressColumn ? "取消進度欄位" : "設為進度欄位"}
              </span>
            </RowMenuItem>
          )}
          <RowMenuItem danger onSelect={onDelete}>
            <span className="flex items-center gap-2">
              <Trash2 size={14} /> 刪除欄位
            </span>
          </RowMenuItem>
        </RowMenu>
      )}
    </div>
  );
}

/** Every item id that's somebody's parent — i.e. every row a "collapse all"
 *  should hide the children of. */
function allParentIds(items: ItemData[]): Set<string> {
  const parentIds = new Set<string>();
  for (const item of items) {
    if (item.parentId) parentIds.add(item.parentId);
  }
  return parentIds;
}

const NO_EVENTS: Record<string, ItemEventSummary> = {};
const NO_PROTO_UNITS: ProtoUnitsData = { options: [], byItem: {} };

export function BoardTable({
  board,
  users,
  userRole,
  currentUserId,
  onAddColumn,
  highlightItemId,
  highlightNonce,
  highlightTab,
  holidays,
  eventSummaries = NO_EVENTS,
  protoUnits = NO_PROTO_UNITS,
  getMemory,
  onTop,
  onLeft,
  onExpanded,
  onCollapsedGroups,
}: {
  /** 這個人上次看這塊表格的狀態(捲到哪裡、展開了哪些列、收起了哪些分組):掛上來時讀一次,回到那裡。 */
  getMemory?: () => import("@/shared/lib/uiPrefs").BoardMemory;
  /** 橫向捲動時回報位置。 */
  onLeft?: (left: number) => void;
  /** 展開 / 收起工作項後回報:使用者展開了哪些(預設全部收起來,只記展開的)。 */
  onExpanded?: (ids: string[]) => void;
  /** 收起 / 展開分組後回報:收起來的分組。 */
  onCollapsedGroups?: (ids: string[]) => void;
  /** 縱向捲動時回報位置(由外面延遲存到帳號上)。 */
  onTop?: (top: number) => void;
  board: BoardWithData;
  users: UserOption[];
  userRole: UserRole;
  currentUserId: string;
  highlightNonce?: string | null;
  /** 自動打開的項目停在哪一個分頁;不認得的值就當作「更新」。 */
  highlightTab?: string | null;
  onAddColumn: () => void;
  highlightItemId?: string | null;
  holidays: Holiday[];
  /** 每個工作項最近切成進行中、完成的時間與最近一筆更新,給最右邊三個唯讀欄位用。 */
  eventSummaries?: Record<string, ItemEventSummary>;
  /** 「使用樣機」欄的資料:看板可選的樣機,與每個工作項用到哪幾台。 */
  protoUnits?: ProtoUnitsData;
}) {
  const canEditStructure = canManageStructure(userRole);
  const router = useRouter();
  const [prevBoard, setPrevBoard] = useState(board);
  const [groupOrder, setGroupOrder] = useState(() => board.groups.map((g) => g.id));
  const [columnOrder, setColumnOrder] = useState(() => board.columns.map((c) => c.id));
  // groupOrder/columnOrder are locally-reorderable copies of the board's own
  // lists — but a plain useState initializer only runs on first mount, so a
  // group/column added after a revalidated refresh (new `board` prop) would
  // never appear without this resync, even though the data arrived correctly.
  if (board !== prevBoard) {
    setPrevBoard(board);
    setGroupOrder(board.groups.map((g) => g.id));
    setColumnOrder(board.columns.map((c) => c.id));
  }
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [groupFilterId, setGroupFilterId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [nameWidth, setNameWidth] = useState(DEFAULT_NAME_COLUMN_WIDTH);
  // Rows ticked for a bulk edit. Kept here rather than per group so one
  // selection can span groups, and so the action bar knows the whole set.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  // Starting fully expanded meant every render — including the very first,
  // server-rendered one — walked and rendered every item on the board, no
  // matter how deep. Collapsing anything with children by default (the
  // highlight-driven auto-expand below still opens the right ancestor
  // chain when needed) means a board's initial render cost tracks its
  // top-level item count, not its total item count.
  // 上次展開的列照樣展開(新出現的父項仍然預設收起來)。
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => {
    const all = allParentIds(board.items);
    const expanded = getMemory?.().tableExpanded;
    if (!expanded) return all;
    const open = new Set(expanded);
    return new Set([...all].filter((id) => !open.has(id)));
  });
  // 展開 / 收起一變就記(第一次畫出來不算)。
  const collapseReadyRef = useRef(false);
  useEffect(() => {
    if (!collapseReadyRef.current) {
      collapseReadyRef.current = true;
      return;
    }
    onExpanded?.([...allParentIds(board.items)].filter((id) => !collapsedIds.has(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsedIds]);
  // 收起來的分組:分組的收放狀態在各分組自己身上,這裡只負責記。
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set(getMemory?.().tableGroupsCollapsed ?? []));
  // 父項被收成一行時看不到子項,勾它就連整個子樹一起勾(展開著的只勾自己)。
  const toggleSelected = useCallback(
    (itemId: string, selected: boolean) => {
      setSelectedIds((prev) => toggleRowSelection(board.items, prev, itemId, selected, collapsedIds.has(itemId)));
    },
    [board.items, collapsedIds]
  );
  const hasAutoSizedRef = useRef(false);
  const tableRootRef = useRef<HTMLDivElement>(null);
  // 滑到某個工作項時,左右兩塊(名稱 / 資料欄)的同一列一起框起來。
  const rowHover = useRowHoverFrame();
  const scrollPanesRef = useRef<Map<string, HTMLDivElement>>(new Map());

  function expandGroup(groupItems: ItemData[]) {
    const ids = allParentIds(groupItems);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }

  function collapseGroup(groupItems: ItemData[]) {
    const ids = allParentIds(groupItems);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  }

  function toggleCollapse(itemId: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  // 橫向捲到哪裡:新掛上來的欄位窗格(分組後來才展開 / 畫出來)要跟已經捲到的位置一致。
  const leftRef = useRef(0);
  function registerScrollPane(key: string, el: HTMLDivElement | null) {
    if (el) {
      scrollPanesRef.current.set(key, el);
      if (leftRef.current > 0 && el.scrollLeft !== leftRef.current) el.scrollLeft = leftRef.current;
    } else scrollPanesRef.current.delete(key);
  }

  // The frozen name column and the data columns are two separate, independently
  // scrolling panes (see the two-pane layout below) — position:sticky can't hide
  // scrolled-past content from a sibling column, only paint over what's directly
  // beneath it, so a wide table with many columns eventually shows other columns'
  // cells peeking out past the "frozen" column instead of staying hidden behind it.
  // Keeping the header's and every group's data pane in one real, separately
  // clipped scroll container (synced here) avoids that entirely.
  function handlePaneScroll(sourceKey: string) {
    const source = scrollPanesRef.current.get(sourceKey);
    if (!source) return;
    const left = source.scrollLeft;
    for (const [key, el] of scrollPanesRef.current) {
      if (key !== sourceKey && el.scrollLeft !== left) el.scrollLeft = left;
    }
    leftRef.current = left;
    onLeft?.(Math.round(left));
  }
  const visibleIds = useMemo(
    () =>
      computeVisibleItemIds(
        board.items,
        filters,
        searchQuery,
        board.columns.filter((c) => c.type === "PERSON").map((c) => c.id)
      ),
    [board.items, board.columns, filters, searchQuery]
  );
  const expandIds = useMemo(
    () => computeAncestorIds(board.items, highlightItemId),
    [board.items, highlightItemId]
  );
  // When the board computes Start/Days/Finish from manual columns, a locked
  // cell has a concrete answer to "then what do I change?" — name those two
  // columns rather than leaving the generic "it's calculated" message.
  const manualScheduleHint = useMemo(
    () =>
      buildManualScheduleHint(board.columns, board.manualStartColumnId, board.manualDurationColumnId),
    [board.columns, board.manualStartColumnId, board.manualDurationColumnId]
  );

  // Task-name color by status — same rule and board-configured colors as
  // the Gantt view (BoardGantt.tsx's ganttStatusColor), via the shared
  // resolveItemNameColor helper.

  const nameColors = useMemo(() => {
    const map = new Map<string, string>();
    if (!board.ganttStartColumnId || !board.ganttDurationColumnId) return map;
    const statusColumn = resolveStatusColumn(board);
    const holidaySet = new Set(holidays.map((h) => h.date));
    for (const item of board.items) {
      const range = computeRolledUpDateRange(
        item,
        board.items,
        board.ganttStartColumnId,
        board.ganttDurationColumnId,
        board.ganttDurationMode,
        holidaySet,
        { predColumnId: board.predColumnId }
      );
      const color = resolveItemNameColor(item, board, statusColumn, range);
      if (color) map.set(item.id, color);
    }
    return map;
  }, [board, holidays]);
  // Clicking a notification (or any other ?highlight= link) should open that
  // item's card directly, not just scroll the row into view — re-arms on
  // every new highlightItemId so a second, different notification click
  // reopens it even if the user already closed the modal from the first one.
  // Keyed on highlightNonce too: re-clicking the SAME notification sends the
  // same itemId both times, so the nonce (a timestamp, set fresh per click by
  // the sender) is what tells this apart from "nothing happened".
  // "Adjust state during render" (not an effect) so it fires exactly once
  // per prop change, same pattern as ItemDetailModal's own tab reset.
  const highlightKey = highlightItemId ? `${highlightItemId}#${highlightNonce ?? ""}` : null;
  const [autoOpenItemId, setAutoOpenItemId] = useState<string | null>(highlightItemId ?? null);
  const [prevHighlightKey, setPrevHighlightKey] = useState(highlightKey);
  if (highlightKey !== prevHighlightKey) {
    setPrevHighlightKey(highlightKey);
    if (highlightItemId) setAutoOpenItemId(highlightItemId);
  }
  const autoOpenItem = autoOpenItemId ? (board.items.find((i) => i.id === autoOpenItemId) ?? null) : null;
  const autoOpenTab: ItemDetailTab = (["updates", "files", "links", "activity", "card", "checklist", "cost"] as const).find((t) => t === highlightTab) ?? "updates";  const lockedScheduleFields = useMemo(() => {
    const linkColumn = board.columns.find((c) => c.id === board.linkColumnId);
    const typeColumn = board.columns.find((c) => c.id === board.typeColumnId);
    return resolveLockedScheduleFields(
      board.items,
      board.predColumnId,
      board.linkColumnId,
      linkColumn?.options,
      board.typeColumnId,
      typeColumn?.options,
      board.manualStartColumnId,
      board.manualDurationColumnId
    );
  }, [
    board.items,
    board.columns,
    board.predColumnId,
    board.linkColumnId,
    board.typeColumnId,
    board.manualStartColumnId,
    board.manualDurationColumnId,
  ]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const groupsById = new Map(board.groups.map((g) => [g.id, g]));
  const columnsById = new Map(board.columns.map((c) => [c.id, c]));
  const orderedColumns = columnOrder
    .map((id) => columnsById.get(id))
    .filter((c): c is ColumnData => c !== undefined);
  const itemsByGroup = new Map<string, ItemData[]>();
  for (const item of board.items) {
    const list = itemsByGroup.get(item.groupId) ?? [];
    list.push(item);
    itemsByGroup.set(item.groupId, list);
  }

  // 名稱欄一開始就寬到看得到每個項目的全名(含收合著的子項目),照畫面上真正的字型量字。
  // 只做一次;使用者之後照樣可以拖。
  useEffect(() => {
    if (hasAutoSizedRef.current || board.items.length === 0) return;
    let cancelled = false;
    void (async () => {
      // 字型還沒載入完就量,量的是備用字型,中文字寬會差一截。
      try {
        await document.fonts?.ready;
      } catch {}
      const root = tableRootRef.current;
      if (cancelled || hasAutoSizedRef.current || !root) return;
      const measureText = createTextMeasurer(root.querySelector("[data-item-name-button]") ?? root);
      if (!measureText) return;
      hasAutoSizedRef.current = true;
      // WBS 編號只在自己的分組裡有意義,逐組算。
      const itemsOfGroup = new Map<string, ItemData[]>();
      for (const item of board.items) itemsOfGroup.set(item.groupId, [...(itemsOfGroup.get(item.groupId) ?? []), item]);
      const codes = new Map<string, string>();
      for (const groupItems of itemsOfGroup.values()) {
        for (const [id, code] of computeWbsCodes(groupItems)) codes.set(id, code);
      }
      setNameWidth(
        fitNameColumnWidth({
          items: board.items,
          codeOf: (id) => codes.get(id),
          // 編號是 12px 粗體,跟名稱之間隔 4px;名稱是 14px。
          measure: (text, kind) => (kind === "code" ? measureText(text, 12, "700") + 4 : measureText(text, 14)),
          indentPerLevel: 20,
          chrome: NAME_CELL_CHROME_WIDTH,
          min: DEFAULT_NAME_COLUMN_WIDTH,
          max: autoFitCap(root.clientWidth || 1200, AUTO_FIT_MAX_NAME_COLUMN_WIDTH),
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [board.items]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setGroupOrder((ids) => {
      const oldIndex = ids.indexOf(String(active.id));
      const newIndex = ids.indexOf(String(over.id));
      const next = arrayMove(ids, oldIndex, newIndex);
      reorderGroups(board.id, next);
      return next;
    });
  }

  function handleColumnDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setColumnOrder((ids) => {
      const oldIndex = ids.indexOf(String(active.id));
      const newIndex = ids.indexOf(String(over.id));
      const next = arrayMove(ids, oldIndex, newIndex);
      reorderColumns(board.id, next);
      return next;
    });
  }

  async function handleAddGroup() {
    const group = await createGroup(board.id, "新分組");
    // revalidatePath alone doesn't reliably refresh an already-open client
    // on a large board — force it so the new group actually renders.
    router.refresh();
    // The board can be long (many groups/items above), so a new group
    // appended at the bottom is easy to miss without this — it looked like
    // the button "did nothing" even though it worked every time. The new
    // group's DOM node appears only after the refresh above re-renders,
    // which can take a render past this point, so poll briefly rather
    // than assume one frame.
    let attempts = 0;
    const tryScroll = () => {
      const el = document.querySelector<HTMLElement>(`[data-group-id="${group.id}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.querySelector("input")?.focus();
      } else if (attempts++ < 20) {
        setTimeout(tryScroll, 100);
      }
    };
    tryScroll();
  }

  // 框選一欄的一段儲存格,Ctrl+V 把試算表複製的內容換進去(見 usePasteIntoRange)。
  const rowsRef = useRef<HTMLDivElement>(null);
  // 橫向也回到上次的位置(欄位窗格一個個掛上來時各自對齊,這裡再把表頭窗格推一次,讓其他窗格跟上)。
  useEffect(() => {
    const left = getMemory?.().tableLeft;
    if (!left) return;
    const id = requestAnimationFrame(() => {
      leftRef.current = left;
      const header = scrollPanesRef.current.get("header");
      if (header) header.scrollLeft = left;
      for (const pane of scrollPanesRef.current.values()) pane.scrollLeft = left;
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 回到上次捲到的位置:只在第一次畫出來做一次(有 highlight 連結時以那個項目為主,不搶捲動)。
  useEffect(() => {
    const el = rowsRef.current;
    const top = getMemory?.().tableTop;
    if (!el || !top || highlightItemId) return;
    const id = requestAnimationFrame(() => {
      el.scrollTop = top;
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pasteIntoRange = usePasteIntoRange({ board, users });
  const { range: cellRange } = useCellRangeSelection(rowsRef, pasteIntoRange);
  const rangeColumnName = cellRange ? (board.columns.find((c) => c.id === cellRange.columnId)?.name ?? "") : "";

  // 完成時間要看「現在是不是完成狀態」:切回別的狀態就清掉。狀態判斷跟儀表板同一套。
  const statusColumn = resolveStatusColumn(board);
  const summaries = useMemo(() => {
    const options = statusColumn ? getStatusOptions(statusColumn.options) : [];
    const out: Record<string, ItemEventSummary> = {};
    for (const item of board.items) {
      const summary = eventSummaries[item.id];
      if (!summary) continue;
      const value = statusColumn ? item.cellValues.find((cv) => cv.columnId === statusColumn.id)?.value : null;
      const option = options.find((o) => o.id === value);
      const doneNow = option ? classifyStatusOption(option, board.reportDoneOptionIds) === "done" : false;
      out[item.id] = { ...summary, completedAt: completedAtOf(summary, doneNow) };
    }
    return out;
  }, [board.items, board.reportDoneOptionIds, statusColumn, eventSummaries]);

  // A lamp beside each Pred cell, coloured by what the PREDECESSOR's own
  // state means for this item — done, still running, or already late.
  const predLamps = useMemo(
    () =>
      resolvePredLamps(
        board.items,
        board,
        new Set(holidays.map((h) => h.date)),
        Object.fromEntries(Object.entries(summaries).map(([id, s]) => [id, s.completedAt ?? undefined]))
      ),
    [board, holidays, summaries]
  );

  function startNameColumnResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = nameWidth;
    function onMove(ev: PointerEvent) {
      const next = startWidth + (ev.clientX - startX);
      setNameWidth(Math.min(MAX_NAME_COLUMN_WIDTH, Math.max(MIN_NAME_COLUMN_WIDTH, next)));
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <ItemEventsProvider summaries={summaries}>
    <ItemProtoUnitsProvider data={protoUnits}>
    <div ref={tableRootRef} className="flex h-full flex-col" {...rowHover}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="shrink-0 whitespace-nowrap text-neutral-500 dark:text-neutral-400">專案(分組)</span>
        <select
          value={groupFilterId}
          onChange={(e) => setGroupFilterId(e.target.value)}
          className="rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 px-2 py-1 text-xs outline-none focus:border-blue-500"
        >
          <option value="">全部</option>
          {board.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        {groupFilterId && (
          <button
            type="button"
            onClick={() => setGroupFilterId("")}
            className="text-xs text-neutral-400 dark:text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-100"
          >
            清除
          </button>
        )}
        <div className="relative sm:ml-2">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋項目名稱或編號..."
            className="w-48 rounded-md border border-neutral-300 dark:border-neutral-600 dark:bg-neutral-900 py-1 pl-7 pr-2 text-xs outline-none focus:border-blue-500"
          />
        </div>
        <div className="ml-auto">
          <UndoRedoButtons />
        </div>
      </div>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <FilterBar columns={orderedColumns} users={users} filters={filters} onChange={setFilters} />
        <SavedViewBar
          boardId={board.id}
          currentConfig={{ filters, groupFilterId, searchQuery }}
          onApply={(config) => {
            setFilters(config.filters);
            setGroupFilterId(config.groupFilterId);
            setSearchQuery(config.searchQuery);
          }}
        />
      </div>

      {selectedIds.size > 0 && (
        <BulkEditBar
          boardId={board.id}
          columns={board.columns}
          users={users}
          selectedIds={selectedIds}
          onClear={clearSelection}
        >
          <BulkStructureActions
            board={board}
            selectedIds={selectedIds}
            canCopyMove={canEditStructure}
            canDelete={canEditStructure}
            onDone={clearSelection}
          />
        </BulkEditBar>
      )}
      <div className="flex flex-1 flex-col overflow-hidden rounded-lg border-2 border-neutral-800">
      <div className="flex shrink-0 items-center border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-xs font-medium text-neutral-500 dark:text-neutral-400">
        <div
          className="relative shrink-0 border-r border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-2"
          style={{ width: frozenPaneWidth(nameWidth) }}
        >
          <span className="ml-6">項目名稱</span>
          <div
            onPointerDown={startNameColumnResize}
            className="absolute right-0 top-0 z-20 h-full w-1 cursor-col-resize hover:bg-blue-400"
          />
        </div>
        <DndContext
          id="board-columns-dnd"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleColumnDragEnd}
        >
          <div
            ref={(el) => registerScrollPane("header", el)}
            onScroll={() => handlePaneScroll("header")}
            className="min-w-0 flex-1 overflow-x-auto"
          >
            <div
              className="grid w-fit items-center"
              style={{ gridTemplateColumns: gridTemplate(orderedColumns.length) }}
            >
              <SortableContext items={columnOrder} strategy={horizontalListSortingStrategy}>
                {orderedColumns.map((col) => (
                  <SortableColumnHeader
                    key={col.id}
                    col={col}
                    canEditStructure={canEditStructure}
                    isProgressColumn={board.progressColumnId === col.id}
                    onSetProgressColumn={() =>
                      setProgressColumn(board.id, board.progressColumnId === col.id ? null : col.id)
                    }
                    onDelete={() => deleteColumn(board.id, col.id)}
                  />
                ))}
              </SortableContext>
              <div className="flex items-center border-r border-neutral-200 px-2 dark:border-neutral-700">
                <span className="truncate">{PROTO_COLUMN_LABEL}</span>
              </div>
              {EVENT_COLUMN_LABELS.map((label) => (
                <div
                  key={label}
                  title="系統自動記錄,不能編輯"
                  className="flex items-center border-r border-neutral-200 px-2 dark:border-neutral-700"
                >
                  <span className="truncate">{label}</span>
                </div>
              ))}
              {canEditStructure && (
                <button
                  type="button"
                  onClick={onAddColumn}
                  className="flex items-center justify-center text-neutral-400 dark:text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-100"
                  aria-label="新增欄位"
                >
                  <Plus size={16} />
                </button>
              )}
            </div>
          </div>
        </DndContext>
      </div>

      <div ref={rowsRef} onScroll={onTop ? (e) => onTop(Math.round(e.currentTarget.scrollTop)) : undefined} className="flex-1 overflow-y-auto p-2">
      <DndContext
        id="board-groups-dnd"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={groupOrder} strategy={verticalListSortingStrategy}>
          <div className="space-y-4">
            {groupOrder.map((groupId) => {
              const group = groupsById.get(groupId);
              if (!group) return null;
              if (groupFilterId && groupId !== groupFilterId) return null;
              return (
                <GroupSection
                  key={group.id}
                  boardId={board.id}
                  group={group}
                  items={itemsByGroup.get(group.id) ?? []}
                  otherGroups={board.groups
                    .filter((g) => g.id !== group.id)
                    .map((g) => ({ id: g.id, name: g.name, items: itemsByGroup.get(g.id) ?? [] }))}
                  columns={orderedColumns}
                  users={users}
                  progressColumnId={board.progressColumnId}
                  ganttStartColumnId={board.ganttStartColumnId}
                  ganttDurationColumnId={board.ganttDurationColumnId}
                  ganttEndColumnId={board.ganttEndColumnId}
                  predColumnId={board.predColumnId}
                  linkColumnId={board.linkColumnId}
                  lagColumnId={board.lagColumnId}
                  manualStartColumnId={board.manualStartColumnId}
                  manualDurationColumnId={board.manualDurationColumnId}
                  lockedScheduleFields={lockedScheduleFields}
                  userRole={userRole}
                  currentUserId={currentUserId}
                  visibleIds={visibleIds}
                  nameWidth={nameWidth}
                  highlightItemId={highlightItemId}
                  expandIds={expandIds}
                  levelColors={board.levelColors}
                  nameColors={nameColors}
                  predLamps={predLamps}
                  selectedIds={selectedIds}
                  onToggleSelected={toggleSelected}
                  manualScheduleHint={manualScheduleHint}
                  collapsedIds={collapsedIds}
                  onToggleCollapse={toggleCollapse}
                  onExpandGroup={() => expandGroup(itemsByGroup.get(group.id) ?? [])}
                  onCollapseGroup={() => collapseGroup(itemsByGroup.get(group.id) ?? [])}
                  registerScrollPane={registerScrollPane}
                  onPaneScroll={handlePaneScroll}
                  initialCollapsed={collapsedGroups.has(group.id)}
                  onCollapsedChange={(collapsed) => {
                    const next = new Set(collapsedGroups);
                    if (collapsed) next.add(group.id);
                    else next.delete(group.id);
                    setCollapsedGroups(next);
                    onCollapsedGroups?.([...next]);
                  }}
                />
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      {canEditStructure && (
        <button
          type="button"
          onClick={handleAddGroup}
          className="mt-4 flex items-center gap-1 text-sm text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100"
        >
          <Plus size={14} /> 新增分組
        </button>
      )}
      </div>
      </div>

      {cellRange && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-neutral-900 px-4 py-1.5 text-xs text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
        >
          已框選「{rangeColumnName}」欄 {cellRange.itemIds.length} 格・按 Ctrl+V 貼上・Esc 取消
        </div>
      )}

      <ItemDetailModal
        boardId={board.id}
        item={autoOpenItem}
        columns={orderedColumns}
        users={users}
        progressColumnId={board.progressColumnId}
        ganttStartColumnId={board.ganttStartColumnId}
        ganttDurationColumnId={board.ganttDurationColumnId}
        ganttEndColumnId={board.ganttEndColumnId}
        predColumnId={board.predColumnId}
        linkColumnId={board.linkColumnId}
        predLamp={autoOpenItem ? predLamps.get(autoOpenItem.id) : null}
        groupItems={autoOpenItem ? board.items.filter((i) => i.groupId === autoOpenItem.groupId) : undefined}
        lockedScheduleFields={lockedScheduleFields}
        manualScheduleHint={manualScheduleHint}
        userRole={userRole}
        currentUserId={currentUserId}
        open={autoOpenItem !== null}
        onOpenChange={(open) => !open && setAutoOpenItemId(null)}
        initialTab={autoOpenTab}
      />
    </div>
    </ItemProtoUnitsProvider>
    </ItemEventsProvider>
  );
}
