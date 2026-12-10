"use server";

import { revalidatePath } from "next/cache";
import { dispatchWebhooks } from "@/lib/webhooks";
import { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { filterInAppRecipients, notifyItemAssignees, notifyEmailIfNeeded } from "@/shared/lib/notify";
import { executeAutomationRules } from "@/lib/automation";
import { syncGanttDates } from "@/lib/ganttSync";
import {
  resolveLockedScheduleFields,
  checkScheduleWithinAncestorRule,
  describeConstraintConflicts,
  findConstraintConflicts,
} from "@/lib/predecessorLink";
import { syncPredecessorSchedule } from "@/lib/scheduleCascade";
import { pinnedScheduleReason } from "@/lib/constraints";
import { canEditCellValue, canModifyItemSchedule } from "@/shared/lib/permissions";
import { notifyDependentsWhenDone } from "@/lib/predReadyNotify";
import { requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { logActivity } from "@/shared/lib/activityLog";
import { statusActivityDetail } from "@/lib/statusEvent";
import { isItemAssignedToUser, isItemAssignedToTeam } from "@/lib/itemAssignment";
import { loadGroupRoleContext } from "@/lib/groupRoleContext";
import { getPersonIds, getStatusOptions, type CellValueJson } from "@/shared/types/column";
import { itemLink } from "@/shared/lib/notificationLink";
import { doneStatusTarget } from "@/lib/progressDoneStatus";
import { syncSummaryStatusFromChild } from "@/lib/summaryStatusSync";
import { ancestorConstraintWarningsForItem } from "@/lib/ancestorConstraintServer";

/** Human-readable form of a cell's raw value for the activity log — STATUS
 *  values are stored as option ids, so the log needs the option's label,
 *  not the id, to actually be readable. */
function formatCellValueForLog(column: { type: string; options: unknown }, value: unknown): string {
  if (value === null || value === undefined || value === "") return "未設定";
  if (column.type === "STATUS") {
    const option = getStatusOptions(column.options).find((o) => o.id === value);
    return option?.label ?? String(value);
  }
  return String(value);
}

export async function upsertCellValue(
  /** Not trusted for authorization — see requireItemBoardAccess below, which
   *  derives the item's real board instead of taking the caller's word for it. */
  _boardId: string,
  itemId: string,
  columnId: string,
  value: CellValueJson
) {
  const session = await requireSession();
  const boardId = await requireItemBoardAccess(itemId, session);

  const [existing, column, item, board, personColumns] = await Promise.all([
    prisma.cellValue.findUnique({
      where: { itemId_columnId: { itemId, columnId } },
    }),
    prisma.column.findUnique({ where: { id: columnId } }),
    prisma.item.findUnique({
      where: { id: itemId },
      include: { cellValues: true, assignments: true },
    }),
    prisma.board.findUnique({
      where: { id: boardId },
      select: {
        progressColumnId: true,
        reportStatusColumnId: true,
        reportDoneOptionIds: true,
        ganttStartColumnId: true,
        ganttDurationColumnId: true,
        ganttEndColumnId: true,
        predColumnId: true,
        linkColumnId: true,
        lagColumnId: true,
        typeColumnId: true,
        manualStartColumnId: true,
        manualDurationColumnId: true,
      },
    }),
    prisma.column.findMany({ where: { boardId, type: "PERSON" }, select: { id: true } }),
  ]);

  if (column && column.boardId !== boardId) {
    return { error: "欄位不屬於此項目所在的看板" };
  }

  const personColumnIds = personColumns.map((c) => c.id);
  const isAssignedToUser = item ? isItemAssignedToUser(item, personColumnIds, session.userId) : false;
  const groupRole = item ? await loadGroupRoleContext(item.groupId, session.userId) : null;
  const isAssignedToGroupDiscipline =
    item && groupRole ? isItemAssignedToTeam(item, personColumnIds, groupRole.teamUserIds) : false;

  if (
    column &&
    !canEditCellValue(
      session.role,
      column.type,
      column.id === board?.progressColumnId,
      isAssignedToUser,
      isAssignedToGroupDiscipline,
      groupRole?.access.hasScheduleRole ?? false
    )
  ) {
    return { error: "權限不足:你只能編輯自己被指派或負責項目的狀態與進度欄位" };
  }

  const isScheduleColumn =
    column &&
    board &&
    (column.id === board.ganttStartColumnId ||
      column.id === board.ganttDurationColumnId ||
      column.id === board.ganttEndColumnId);
  if (
    isScheduleColumn &&
    item &&
    !canModifyItemSchedule(session.role, item.createdById, session.userId, groupRole?.access.hasScheduleRole ?? false)
  ) {
    return { error: "權限不足:僅建立者或管理者可以修改此項目的時程" };
  }

  if (
    column &&
    board &&
    (column.id === board.ganttStartColumnId ||
      column.id === board.ganttEndColumnId ||
      column.id === board.ganttDurationColumnId)
  ) {
    const [linkColumn, typeColumn, boardItems] = await Promise.all([
      board.linkColumnId
        ? prisma.column.findUnique({ where: { id: board.linkColumnId }, select: { options: true } })
        : null,
      board.typeColumnId
        ? prisma.column.findUnique({ where: { id: board.typeColumnId }, select: { options: true } })
        : null,
      // Scoped to the item's own group: WBS codes, Pred references and
      // parent/child nesting never cross a group, so the whole board would
      // be loaded only to throw most of it away.
      prisma.item.findMany({
        // Board-wide: the lock map and Pred resolution both have to see
        // predecessors that live in another group.
        where: { boardId, deletedAt: null },
        select: {
          id: true,
          parentId: true,
          order: true,
          cellValues: true,
          groupId: true,
          constraintType: true,
          constraintDate: true,
        },
      }),
    ]);
    const locked = resolveLockedScheduleFields(
      boardItems,
      board.predColumnId,
      board.linkColumnId,
      linkColumn?.options,
      board.typeColumnId,
      typeColumn?.options,
      board.manualStartColumnId,
      board.manualDurationColumnId
    );
    const lock = locked.get(itemId);
    const isLocked =
      (column.id === board.ganttStartColumnId && lock?.startLocked) ||
      (column.id === board.ganttEndColumnId && lock?.endLocked) ||
      (column.id === board.ganttDurationColumnId && lock?.daysLocked);
    if (isLocked) {
      const target = boardItems.find((i) => i.id === itemId);
      const pinned =
        column.id !== board.ganttDurationColumnId &&
        pinnedScheduleReason({ type: target?.constraintType ?? null, date: target?.constraintDate ?? null });
      return { error: pinned || "此日期/天數由前置依賴或子項目統計自動計算,無法手動編輯" };
    }
  }

  // A summary with a schedule rule of its own owns its dates, so nothing
  // below it may be scheduled outside that window.
  if (typeof value === "string" || typeof value === "number" || value === null) {
    const rejection = await checkScheduleWithinAncestorRule(boardId, itemId, columnId, value);
    if (rejection) return { error: rejection };
  }

  const jsonValue = value === null ? Prisma.JsonNull : value;

  await prisma.cellValue.upsert({
    where: { itemId_columnId: { itemId, columnId } },
    create: { itemId, columnId, value: jsonValue },
    update: { value: jsonValue },
  });

  if (column && item) {
    if (column.type === "PERSON") {
      const oldIds = new Set(getPersonIds(existing?.value));
      const addedIds = getPersonIds(value).filter((id) => !oldIds.has(id));
      for (const userId of addedIds) {
        const assignee = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
        if (!assignee) {
          // Not a real User — likely a Resource (tool/vendor), which has no
          // account to notify. Still log the assignment if we can name it.
          const resource = await prisma.resource.findUnique({ where: { id: userId }, select: { name: true } });
          if (resource) {
            await logActivity(itemId, session.userId, `「${column.name}」指派給 ${resource.name}`);
          }
          continue;
        }
        await logActivity(itemId, session.userId, `「${column.name}」指派給 ${assignee.name}`);
        if (userId === session.userId) continue;
        const message = `「${column.name}」指派給你`;
        const [notifiableId] = await filterInAppRecipients(prisma, "ASSIGNED", [userId]);
        if (notifiableId) {
          await prisma.notification.create({
            data: {
              userId,
              actorId: session.userId,
              type: "ASSIGNED",
              itemId,
              message,
            },
          });
        }
        await notifyEmailIfNeeded(userId, "ASSIGNED", message, itemLink(boardId, itemId));
      }
    } else {
      const changed =
        JSON.stringify(existing?.value ?? null) !== JSON.stringify(value);
      if (changed) {
        const oldLabel = formatCellValueForLog(column, existing?.value ?? null);
        const newLabel = formatCellValueForLog(column, value);
        await logActivity(
          itemId,
          session.userId,
          `「${column.name}」已更新:${oldLabel} → ${newLabel}`,
          await statusActivityDetail(boardId, column, value)
        );
        await notifyItemAssignees(
          prisma,
          itemId,
          session.userId,
          "UPDATED",
          `「${column.name}」:${oldLabel} → ${newLabel}`
        );
        if (column.type === "STATUS") {
          await executeAutomationRules(boardId, itemId, columnId, value, session.userId);
          // 子項目切成進行中 / 完成:還沒開始的上層(摘要)項目跟著切成進行中,並記下是哪個子項目造成的。
          await syncSummaryStatusFromChild(boardId, itemId, session.userId, columnId);
        }
        // Marking something done is what unblocks whoever was waiting on it —
        // the Pred lamp turns green at the same moment, but nobody watches a
        // field on someone else's row.
        await notifyDependentsWhenDone(
          boardId,
          itemId,
          session.userId,
          item.cellValues,
          columnId,
          value
        );
        if (column.type === "DATE" || column.type === "NUMBER") {
          await syncGanttDates(boardId, itemId, columnId, value);
        }
        await syncPredecessorSchedule(boardId, itemId, columnId);
      }
    }
  }

  await dispatchWebhooks(boardId, "item.updated", { itemId, columnId, value });

  // 進度填到 100%,狀態跟著變成「完成」(不然進度滿了、狀態還是 Planned,逾期也不會標紅,
  // 因為系統把進度 100% 視為完成)。走同一個函式,所以活動紀錄、通知、自動化規則、後續項目的提醒都照常。
  if (column && board && column.id === board.progressColumnId && typeof value === "number" && value >= 1) {
    const statusColumns = await prisma.column.findMany({
      where: { boardId, type: "STATUS" },
      select: { id: true, type: true, name: true, options: true },
    });
    const target = doneStatusTarget(statusColumns, board.reportStatusColumnId, board.reportDoneOptionIds);
    if (target) {
      const current = item?.cellValues.find((cv) => cv.columnId === target.columnId)?.value;
      if (typeof current !== "string" || !target.doneOptionIds.includes(current)) {
        await upsertCellValue(boardId, itemId, target.columnId, target.optionId);
      }
    }
  }

  revalidatePath(`/boards/${boardId}`);

  // The edit is saved; this only tells the editor that a 必須完成於 on this
  // item — or on something scheduled after it — now fights its predecessors.
  const conflicts = await findConstraintConflicts(boardId, itemId, { editedColumnId: columnId, downstream: true });
  // 改的是會動到時程的欄位:這個項目的新時間若超出上層(摘要)項目的日期約束,也要讓人知道(仍已存好)。
  const driveColumns = [
    board?.ganttStartColumnId, board?.ganttDurationColumnId, board?.ganttEndColumnId,
    board?.manualStartColumnId, board?.manualDurationColumnId, board?.predColumnId, board?.linkColumnId, board?.lagColumnId,
  ];
  const ancestorLines = driveColumns.includes(columnId) ? await ancestorConstraintWarningsForItem(boardId, itemId) : [];
  const parts = [
    ...(conflicts.length > 0 ? [describeConstraintConflicts(conflicts, itemId)] : []),
    ...(ancestorLines.length > 0 ? [["已超出上層項目的日期約束:", ...ancestorLines].join("\n")] : []),
  ];
  if (parts.length > 0) return { warning: parts.join("\n\n") };
}
