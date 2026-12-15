"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/shared/components/ui/Modal";
import { canManageStructure } from "@/shared/lib/permissions";
import { MODAL_HELP } from "@/shared/lib/helpTopics";
import type { ColumnData, ItemData, PredOption, UserOption } from "@/shared/types/board";
import type { UserRole } from "@prisma/client";
import { upsertCellValue } from "@/lib/actions/cell";
import { previewSchedule } from "@/lib/actions/predecessorSchedule";
import { listDependentItems, listPredecessorItems, type SchedulePreview } from "@/lib/predecessorLink";
import { DependentItemsRow } from "./DependentItemsRow";
import { ScheduleReasonLine } from "./ScheduleReasonLine";
import { useScheduleExplanation } from "./useScheduleExplanation";
import { AssignmentEditor } from "./AssignmentEditor";
import { ItemProtoUnitsField } from "./ItemProtoUnitsField";
import { CellEditor } from "./cell-editors/CellEditor";
import { OwnerAllocationInput } from "./OwnerAllocationInput";
import { ConstraintRow } from "./item-detail/ConstraintRow";
import { PredPicker } from "./cell-editors/PredPicker";
import { useCrossGroupPredOptions } from "./cell-editors/useCrossGroupPredOptions";
import { PredLampDot } from "./PredLampDot";
import type { PredLamp } from "@/lib/predLamp";
import { getStatusOptions } from "@/shared/types/column";
import { defaultNewPredRelationship } from "@/lib/predEdgeSummary";
import { compareNumericText, computeWbsCodes } from "@/shared/lib/wbs";
import { withWeekday } from "@/shared/lib/weekdayLabel";
import { DateWeekdayHint } from "@/components/ui/DateWeekdayHint";
import { DurationEditor } from "./DurationEditor";

export function AssignmentModal({
  boardId,
  item,
  users,
  currentUserId,
  userRole,
  open,
  onOpenChange,
  columns,
  predColumnId,
  linkColumnId,
  lagColumnId,
  durationColumnId,
  manualStartColumnId,
  ganttStartColumnId,
  ganttEndColumnId,
  canEditSchedule = false,
  groupItems,
  crossGroupPredOptions: providedCrossGroupPredOptions,
  predLamp,
  onScheduleApplied,
}: {
  boardId: string;
  item: ItemData | null;
  users: UserOption[];
  currentUserId: string;
  userRole: UserRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pred/Link/Lag/Duration columns, shown as an extra "時程設定" section
   *  when provided — used by the Gantt view so clicking a bar can edit
   *  these alongside people, instead of needing the full item-detail card.
   *  Gated by canEditSchedule (the same permission that let the modal open
   *  at all), not a separate per-field check. */
  columns?: ColumnData[];
  predColumnId?: string | null;
  linkColumnId?: string | null;
  lagColumnId?: string | null;
  /** The board's actual manual-duration input — manualDurationColumnId
   *  when the board has one configured, else the classic ganttDurationColumnId
   *  ("Days"). Whichever one the item's Start/Finish are actually derived
   *  from, so setting it here has the same effect as editing it directly. */
  durationColumnId?: string | null;
  /** The board's manual-start input ("start(set)") — only set when the
   *  board is in "always computed" mode. Shown as an editable field
   *  alongside duration, since it's the other half of a chain-root item's
   *  base range (Pred/Link only override it for non-root items). */
  manualStartColumnId?: string | null;
  /** Start/Finish columns — shown alongside the fields above as a plain,
   *  never-editable display of the computed result, so changing Pred/Link/
   *  Lag/Duration has somewhere to show its effect before it's applied. */
  ganttStartColumnId?: string | null;
  ganttEndColumnId?: string | null;
  canEditSchedule?: boolean;
  /** Every item in the same group as `item` — used to build the Pred
   *  dropdown (item name -> its WBS code, since that's what's actually
   *  stored) instead of making the user type a WBS code by hand. */
  groupItems?: ItemData[];
  /** 本看板其他分組的工作項(代號已冠上分組名)—— 前置可以跨分組,選單要列得出來。 */
  crossGroupPredOptions?: PredOption[];
  /** What this item's predecessor's state means for it — see resolvePredLamp. */
  predLamp?: PredLamp | null;
  /** Called after a schedule field is saved, for callers whose `item` is a
   *  fetched snapshot rather than a prop that router.refresh() updates —
   *  otherwise the recomputed Start/Finish never reach the display above. */
  onScheduleApplied?: () => void;
}) {
  const router = useRouter();
  const crossGroupPredOptions = useCrossGroupPredOptions(
    boardId,
    item?.groupId,
    providedCrossGroupPredOptions,
    open && !!predColumnId
  );
  const [pendingChange, setPendingChange] = useState<{
    columnId: string;
    value: string | number | null;
    preview: SchedulePreview;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [draftNumber, setDraftNumber] = useState<{ columnId: string; text: string } | null>(null);

  // Reset the schedule-editing state whenever a different item opens, without
  // doing it inside the fetch effect below (which would trigger the
  // react-hooks/set-state-in-effect rule) — adjust state during render instead.
  const openItemKey = open && item ? item.id : null;
  const [prevOpenItemKey, setPrevOpenItemKey] = useState<string | null>(null);
  if (openItemKey !== prevOpenItemKey) {
    setPrevOpenItemKey(openItemKey);
    setPendingChange(null);
    setDraftNumber(null);
  }

  // Who is scheduled off this item — the other side of Pred, which on its own
  // only says what this item points at.
  const dependents = useMemo(
    () =>
      item && groupItems
        ? listDependentItems(item.id, groupItems, {
            predColumnId,
            linkColumnId,
            linkColumnOptions: columns?.find((c) => c.id === linkColumnId)?.options,
            startColumnId: ganttStartColumnId,
            endColumnId: ganttEndColumnId,
          })
        : [],
    [item, groupItems, columns, predColumnId, linkColumnId, ganttStartColumnId, ganttEndColumnId]
  );
  // 這個項目自己參照的前置(跟上面的後續是一體兩面,分兩段顯示)。
  const predecessors = useMemo(
    () =>
      item && groupItems
        ? listPredecessorItems(item.id, groupItems, {
            predColumnId,
            linkColumnId,
            linkColumnOptions: columns?.find((c) => c.id === linkColumnId)?.options,
            startColumnId: ganttStartColumnId,
            endColumnId: ganttEndColumnId,
          })
        : [],
    [item, groupItems, columns, predColumnId, linkColumnId, ganttStartColumnId, ganttEndColumnId]
  );

  // 開始日 / 完成日是被什麼決定的,以及前置的 Lag、哪個前置決定了日期(伺服器依排程引擎算,含跨分組 / 跨看板的前置)。
  const explanation = useScheduleExplanation(boardId, item);
  const shownPredecessors = explanation?.predecessors ?? predecessors;

  if (!item) return null;

  async function handleScheduleFieldChange(columnId: string, value: string | number | null) {
    if (!item) return;
    setPreviewLoading(true);
    try {
      const preview = await previewSchedule(boardId, item.id, columnId, value);
      const currentStart = ganttStartColumnId
        ? (item.cellValues.find((cv) => cv.columnId === ganttStartColumnId)?.value as string | undefined) ?? null
        : null;
      const currentEnd = ganttEndColumnId
        ? (item.cellValues.find((cv) => cv.columnId === ganttEndColumnId)?.value as string | undefined) ?? null
        : null;
      if (!preview || (preview.start === currentStart && preview.end === currentEnd)) {
        await upsertCellValue(boardId, item.id, columnId, value);
        router.refresh();
        onScheduleApplied?.();
        return;
      }
      setPendingChange({ columnId, value, preview });
    } finally {
      setPreviewLoading(false);
    }
  }

  async function confirmPendingChange() {
    if (!item || !pendingChange) return;
    await upsertCellValue(boardId, item.id, pendingChange.columnId, pendingChange.value);
    setPendingChange(null);
    router.refresh();
    onScheduleApplied?.();
  }

  function cancelPendingChange() {
    setPendingChange(null);
  }

  const scheduleColumns = [predColumnId, linkColumnId, lagColumnId, durationColumnId, manualStartColumnId]
    .map((id) => columns?.find((c) => c.id === id))
    .filter((c): c is ColumnData => !!c);

  // 負責人(人員欄位)與日期約束跟排程欄位放在同一個視窗:點長條就能一併設定,不用再開項目卡片。
  const ownerColumn = columns?.find((c) => c.name === "負責人" && c.type === "PERSON");
  const endValueForConstraint = ganttEndColumnId
    ? item.cellValues.find((cv) => cv.columnId === ganttEndColumnId)?.value
    : null;
  // 這個項目現在的 Start / Finish(改天數的即時預覽面板「原來」那一欄)。
  const startValueNow = ganttStartColumnId ? item.cellValues.find((cv) => cv.columnId === ganttStartColumnId)?.value : null;
  const endValueNow = ganttEndColumnId ? item.cellValues.find((cv) => cv.columnId === ganttEndColumnId)?.value : null;
  const durationValueForConstraint = durationColumnId
    ? item.cellValues.find((cv) => cv.columnId === durationColumnId)?.value
    : null;

  // Item name -> its WBS code, so Pred can be picked from a list instead of
  // typed by hand — codes are group-scoped (same rule as the lock check and
  // the table's own WBS badges), so this only ever offers items from the
  // same group `item` is in.
  const predCodes = groupItems ? computeWbsCodes(groupItems) : null;
  const predOptions =
    groupItems && predCodes
      ? groupItems
          .filter((i) => i.id !== item.id)
          .map((i) => ({ id: i.id, code: predCodes.get(i.id) ?? "", name: i.name }))
          .filter((o) => o.code)
          .sort((a, b) => compareNumericText(a.code, b.code))
          .concat(crossGroupPredOptions ?? [])
      : [];
  const parentCode = item.parentId ? (predCodes?.get(item.parentId) ?? undefined) : undefined;
  const ownPredCode = predCodes?.get(item.id);
  // 這個項目自己:不能當自己的前置,但清單要把它畫在原本的位置(標紅框、不能選)。
  const currentPredOption = ownPredCode
    ? { id: item.id, code: ownPredCode, name: item.name, parentId: item.parentId }
    : undefined;

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`${item.name} — 人員分配`} size="lg" help={MODAL_HELP.assignment}>
      <div className="mb-4">
        <AssignmentEditor
          boardId={boardId}
          itemId={item.id}
          users={users}
          userRole={userRole}
          currentUserId={currentUserId}
          onChanged={() => router.refresh()}
        />
      </div>

      <ItemProtoUnitsField
        itemId={item.id}
        canEdit={canManageStructure(userRole) || item.assignments.some((a) => a.userId === currentUserId)}
        className="mt-4 flex items-center justify-between gap-3 border-t border-neutral-100 pt-4 dark:border-neutral-700"
        labelClassName="text-neutral-500 dark:text-neutral-400"
      />

      {scheduleColumns.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-neutral-100 dark:border-neutral-700 pt-4">
          <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">時程設定</h3>

          {(ganttStartColumnId || ganttEndColumnId) &&
            (() => {
              const startValue = ganttStartColumnId
                ? ((item.cellValues.find((cv) => cv.columnId === ganttStartColumnId)?.value as
                    | string
                    | undefined) ?? null)
                : null;
              const endValue = ganttEndColumnId
                ? ((item.cellValues.find((cv) => cv.columnId === ganttEndColumnId)?.value as
                    | string
                    | undefined) ?? null)
                : null;
              return (
                <div className="grid grid-cols-2 gap-3 rounded-md bg-neutral-50 dark:bg-neutral-800 px-3 py-2 text-sm">
                  {ganttStartColumnId && (
                    <div>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">Start</span>
                      <p className="text-neutral-800 dark:text-neutral-100">
                        {startValue ? withWeekday(startValue) : "未設定"}
                        {pendingChange && pendingChange.preview.start !== startValue && (
                          <span className="ml-1 font-medium text-blue-600">
                            → {withWeekday(pendingChange.preview.start)}
                          </span>
                        )}
                      </p>
                    </div>
                  )}
                  {ganttEndColumnId && (
                    <div>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">Finish</span>
                      <p className="text-neutral-800 dark:text-neutral-100">
                        {endValue ? withWeekday(endValue) : "未設定"}
                        {pendingChange && pendingChange.preview.end !== endValue && (
                          <span className="ml-1 font-medium text-blue-600">
                            → {withWeekday(pendingChange.preview.end)}
                          </span>
                        )}
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}

          {pendingChange && (
            <div className="flex items-center justify-between rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
              <span>此變更將調整時程,是否套用?</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={cancelPendingChange}
                  className="rounded px-2 py-1 text-neutral-600 dark:text-neutral-400 hover:bg-white dark:hover:bg-neutral-900"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={confirmPendingChange}
                  className="rounded bg-blue-600 px-2 py-1 font-medium text-white hover:bg-blue-700"
                >
                  確認套用
                </button>
              </div>
            </div>
          )}

          <DependentItemsRow dependents={dependents} predecessors={shownPredecessors} adjust={{ boardId, itemId: item.id, itemName: item.name }} jump={{ boardId, onClose: () => onOpenChange(false) }} className="border-t border-neutral-100 dark:border-neutral-700 pt-3" />

          {scheduleColumns.map((col) => {
            const rawValue = item.cellValues.find((cv) => cv.columnId === col.id)?.value as
              | string
              | number
              | null
              | undefined;
            const displayValue = pendingChange?.columnId === col.id ? pendingChange.value : (rawValue ?? null);
            const isPredWithOptions = col.id === predColumnId && groupItems;
            const fieldDisabled = !canEditSchedule || previewLoading;
            const selectClass =
              "w-full rounded border-none bg-transparent px-2 py-1 text-sm outline-none hover:bg-neutral-50 dark:hover:bg-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-1 focus:ring-blue-400 disabled:opacity-50";
            return (
              <div key={col.id}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex shrink-0 items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {col.id === predColumnId && <PredLampDot lamp={predLamp} />}
                  {col.name}
                </span>
                <div className="w-56">
                  {isPredWithOptions ? (
                    <PredPicker
                      boardId={boardId}
                      value={typeof displayValue === "string" ? displayValue : null}
                      options={predOptions}
                      current={currentPredOption}
                      getDefaultRelationship={() => {
                        const linkValue = item.cellValues.find((cv) => cv.columnId === linkColumnId)?.value;
                        const linkColumn = columns?.find((c) => c.id === linkColumnId);
                        return defaultNewPredRelationship(getStatusOptions(linkColumn?.options).find((o) => o.id === linkValue)?.label);
                      }}
                      getInheritedLag={() => {
                        const lagValue = lagColumnId ? item.cellValues.find((cv) => cv.columnId === lagColumnId)?.value : null;
                        return typeof lagValue === "number" ? lagValue : null;
                      }}
                      parentCode={parentCode}
                      parentItemId={item.parentId ?? null}
                      disabled={fieldDisabled}
                      onChange={(next) => handleScheduleFieldChange(col.id, next)}
                    />
                  ) : col.type === "STATUS" ? (
                    <select
                      value={typeof displayValue === "string" ? displayValue : ""}
                      disabled={fieldDisabled}
                      onChange={(e) => handleScheduleFieldChange(col.id, e.target.value || null)}
                      className={selectClass}
                    >
                      <option value="">未設定</option>
                      {getStatusOptions(col.options).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : col.id === durationColumnId && col.type === "NUMBER" ? (
                    // 改天數:打字時在這一欄即時預覽 Start day / Finish day(原來 → 更改後,含星期幾),確認了才儲存。
                    <DurationEditor
                      boardId={boardId}
                      itemId={item.id}
                      columnId={col.id}
                      value={typeof rawValue === "number" ? rawValue : null}
                      currentStart={typeof startValueNow === "string" ? startValueNow : null}
                      currentEnd={typeof endValueNow === "string" ? endValueNow : null}
                      disabled={fieldDisabled}
                      inputClassName="w-full rounded border-none bg-transparent px-2 py-1 text-sm outline-none hover:bg-neutral-50 dark:hover:bg-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-1 focus:ring-blue-400 disabled:opacity-50"
                      onSave={async (next) => {
                        const result = await upsertCellValue(boardId, item.id, col.id, next);
                        if (result && typeof result === "object" && "error" in result && typeof result.error === "string") return result.error;
                        router.refresh();
                        onScheduleApplied?.();
                        return null;
                      }}
                    />
                  ) : col.type === "NUMBER" ? (
                    <input
                      type="number"
                      value={
                        draftNumber?.columnId === col.id
                          ? draftNumber.text
                          : (typeof displayValue === "number" ? displayValue : "")
                      }
                      disabled={fieldDisabled}
                      onChange={(e) => setDraftNumber({ columnId: col.id, text: e.target.value })}
                      onBlur={(e) => {
                        setDraftNumber(null);
                        const next = e.target.value === "" ? null : Number(e.target.value);
                        const current = typeof rawValue === "number" ? rawValue : null;
                        if (next !== current) handleScheduleFieldChange(col.id, next);
                      }}
                      className="w-full rounded border-none bg-transparent px-2 py-1 text-sm outline-none hover:bg-neutral-50 dark:hover:bg-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-1 focus:ring-blue-400 disabled:opacity-50"
                    />
                  ) : col.type === "DATE" ? (
                    <>
                      <input
                        type="date"
                        value={typeof displayValue === "string" ? displayValue : ""}
                        disabled={fieldDisabled}
                        onChange={(e) => handleScheduleFieldChange(col.id, e.target.value || null)}
                        className="w-full rounded border-none bg-transparent px-2 py-1 text-sm outline-none hover:bg-neutral-50 dark:hover:bg-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-1 focus:ring-blue-400 disabled:opacity-50"
                      />
                      <DateWeekdayHint value={typeof displayValue === "string" ? displayValue : null} />
                    </>
                  ) : (
                    <CellEditor
                      boardId={boardId}
                      itemId={item.id}
                      column={col}
                      value={rawValue ?? null}
                      users={users}
                      canEdit={false}
                    />
                  )}
                </div>
              </div>
              {col.id === ganttStartColumnId && <ScheduleReasonLine reason={explanation?.start} field="start" className="pt-1" />}
              {col.id === ganttEndColumnId && <ScheduleReasonLine reason={explanation?.finish} field="finish" className="pt-1" />}
              </div>
            );
          })}

          {ownerColumn && (
            <div className="flex items-center justify-between gap-3">
              <span className="shrink-0 text-xs text-neutral-500 dark:text-neutral-400">{ownerColumn.name}</span>
              <div className="flex items-center gap-2">
                <div className="w-44">
                  <CellEditor
                    boardId={boardId}
                    itemId={item.id}
                    column={ownerColumn}
                    value={(item.cellValues.find((cv) => cv.columnId === ownerColumn.id)?.value as string | null | undefined) ?? null}
                    users={users}
                    canEdit={canEditSchedule}
                  />
                </div>
                <OwnerAllocationInput
                  boardId={boardId}
                  item={item}
                  ownerId={
                    (item.cellValues.find((cv) => cv.columnId === ownerColumn.id)?.value as string | null | undefined) ?? null
                  }
                  users={users}
                  canEdit={canEditSchedule}
                />
              </div>
            </div>
          )}

          <ConstraintRow
            itemId={item.id}
            type={item.constraintType}
            date={item.constraintDate}
            refItemId={item.constraintRefItemId}
            refEdge={item.constraintRefEdge}
            refDay={item.constraintRefDay}
            canEdit={canEditSchedule}
            currentEnd={typeof endValueForConstraint === "string" ? endValueForConstraint : null}
            durationDays={typeof durationValueForConstraint === "number" ? durationValueForConstraint : null}
            className=""
          />
        </div>
      )}
    </Modal>
  );
}
