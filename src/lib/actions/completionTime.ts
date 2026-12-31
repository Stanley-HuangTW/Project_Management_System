"use server";

/**
 * 待辦事項 / 工作項切成完成時的工時填寫。誰按完成就填誰自己的工時;
 * 工作項與它的待辦記成專案工時,風險 / 議題的待辦記成對應專案的非專案工時(連到那筆風險)。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess, requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { DAILY_LIMIT_HOURS } from "@/shared/lib/timesheetHours";
import { notifyActivityApprovalNeeded, notifyTimeApprovalNeeded } from "@/shared/lib/approvalNotify";
import { EXEMPT_DECISION_NOTE, isTimesheetExempt } from "@/shared/lib/timesheetApproval";
import { COMPLETION_LOOKBACK_DAYS, MAX_COMPLETION_HOURS } from "@/lib/completionTime";

export type CompletionTarget =
  | { kind: "item"; itemId: string }
  | { kind: "itemTodo"; itemId: string; todoId: string }
  | { kind: "riskTodo"; todoId: string };

/** 這個目標已經登記過的時數(所有人、未退回)。 */
export type LoggedOnTarget = { total: number; mine: number; fromTodos: number; fromChildren: number };

export type CompletionContext = {
  title: string;
  endDate: string;
  hoursPerDay: number;
  holidays: string[];
  /** 我每一天已經登記的時數(專案 + 非專案,未退回)。 */
  logged: Record<string, number>;
  existing: LoggedOnTarget;
};

const round = (n: number) => Math.round(n * 100) / 100;

async function descendantIds(itemId: string): Promise<string[]> {
  const all: string[] = [];
  let parents = [itemId];
  while (parents.length > 0) {
    const children = await prisma.item.findMany({ where: { parentId: { in: parents } }, select: { id: true } });
    parents = children.map((c) => c.id).filter((id) => id !== itemId && !all.includes(id));
    all.push(...parents);
  }
  return all;
}

/** 檢查權限,回傳目標的名稱、看板與寫工時需要的資料。 */
async function resolveTarget(target: CompletionTarget) {
  const session = await requireSession();
  if (target.kind === "riskTodo") {
    const todo = await prisma.riskTodo.findUnique({
      where: { id: target.todoId },
      select: { text: true, riskId: true, risk: { select: { boardId: true, title: true } } },
    });
    if (!todo) return { session, error: "待辦事項不存在" } as const;
    await requireBoardAccess(todo.risk.boardId, session);
    // 風險待辦記在非專案工時:優先用可以連結風險、可以對應專案的類別(預設「突發問題處理」)。
    const categories = await prisma.timeCategory.findMany({
      where: { active: true, allowProject: true },
      orderBy: { order: "asc" },
      select: { id: true, name: true, linkIssue: true },
    });
    const category =
      categories.find((c) => c.linkIssue && c.name === "突發問題處理") ?? categories.find((c) => c.linkIssue) ?? categories[0];
    if (!category) return { session, error: "沒有可以對應專案的工時類別,請管理者到系統設定的「工時類別」開啟一個" } as const;
    return {
      session,
      kind: "riskTodo" as const,
      boardId: todo.risk.boardId,
      title: todo.text,
      riskId: todo.riskId,
      categoryId: category.id,
      todoId: target.todoId,
    };
  }

  const boardId = await requireItemBoardAccess(target.itemId, session);
  const item = await prisma.item.findUnique({ where: { id: target.itemId }, select: { name: true, groupId: true } });
  if (!item) return { session, error: "找不到這個工作項" } as const;
  if (target.kind === "itemTodo") {
    const todo = await prisma.todoItem.findUnique({ where: { id: target.todoId }, select: { itemId: true, text: true } });
    if (!todo || todo.itemId !== target.itemId) return { session, error: "待辦事項不存在" } as const;
    return { session, kind: "itemTodo" as const, boardId, title: todo.text, itemId: target.itemId, todoId: target.todoId, groupId: item.groupId };
  }
  return { session, kind: "item" as const, boardId, title: item.name, itemId: target.itemId, groupId: item.groupId };
}

type Resolved = Exclude<Awaited<ReturnType<typeof resolveTarget>>, { error: string }>;

async function loggedOnTarget(found: Resolved): Promise<LoggedOnTarget> {
  const notRejected = { status: { not: "REJECTED" as const } };
  const children = found.kind === "item" ? await descendantIds(found.itemId) : [];
  const rows =
    found.kind === "riskTodo"
      ? (await prisma.activityTimeEntry.findMany({ where: { ...notRejected, riskTodoId: found.todoId }, select: { userId: true, hours: true } })).map(
          (r) => ({ ...r, todoItemId: null as string | null, itemId: "" })
        )
      : await prisma.timeEntry.findMany({
          where: { ...notRejected, ...(found.kind === "itemTodo" ? { todoItemId: found.todoId } : { itemId: { in: [found.itemId, ...children] } }) },
          select: { userId: true, hours: true, todoItemId: true, itemId: true },
        });
  const sum = (list: typeof rows) => round(list.reduce((total, r) => total + Number(r.hours), 0));
  const own = found.kind === "item" ? rows.filter((r) => r.itemId === found.itemId) : rows;
  return {
    total: sum(rows),
    mine: sum(rows.filter((r) => r.userId === found.session.userId)),
    fromTodos: found.kind === "item" ? sum(own.filter((r) => r.todoItemId)) : 0,
    fromChildren: found.kind === "item" ? sum(rows.filter((r) => r.itemId !== found.itemId)) : 0,
  };
}

async function myHoursByDate(userId: string, endDate: string): Promise<Record<string, number>> {
  const from = new Date(`${endDate}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - COMPLETION_LOOKBACK_DAYS);
  const where = { userId, status: { not: "REJECTED" as const }, date: { gte: from.toISOString().slice(0, 10), lte: endDate } };
  const [project, activity] = await Promise.all([
    prisma.timeEntry.groupBy({ by: ["date"], where, _sum: { hours: true } }),
    prisma.activityTimeEntry.groupBy({ by: ["date"], where, _sum: { hours: true } }),
  ]);
  const logged: Record<string, number> = {};
  for (const row of [...project, ...activity]) logged[row.date] = round((logged[row.date] ?? 0) + Number(row._sum.hours ?? 0));
  return logged;
}

export async function getCompletionContext(target: CompletionTarget): Promise<CompletionContext | { error: string }> {
  const found = await resolveTarget(target);
  if ("error" in found) return { error: found.error! };
  const endDate = taipeiTodayIso();
  const [settings, holidays, logged, existing] = await Promise.all([
    getSystemSettings(),
    listHolidays(),
    myHoursByDate(found.session.userId, endDate),
    loggedOnTarget(found),
  ]);
  return {
    title: found.title,
    endDate,
    hoursPerDay: settings.hoursPerDay,
    holidays: [...toHolidaySet(holidays)],
    logged,
    existing,
  };
}

export type BulkCompletionContext = Omit<CompletionContext, "title" | "existing"> & {
  items: { itemId: string; title: string; existing: LoggedOnTarget }[];
};

/** 批次把多個工作項切成完成時用:我的行事曆一份,每個工作項各自已登記的時數。 */
export async function getBulkCompletionContext(itemIds: string[]): Promise<BulkCompletionContext | { error: string }> {
  const session = await requireSession();
  if (itemIds.length > 200) return { error: "一次最多把 200 個工作項設成完成,請分批" };
  const items: BulkCompletionContext["items"] = [];
  for (const itemId of itemIds) {
    const found = await resolveTarget({ kind: "item", itemId });
    if ("error" in found) return { error: found.error! };
    items.push({ itemId, title: found.title, existing: await loggedOnTarget(found) });
  }
  const endDate = taipeiTodayIso();
  const [settings, holidays, logged] = await Promise.all([getSystemSettings(), listHolidays(), myHoursByDate(session.userId, endDate)]);
  return { endDate, hoursPerDay: settings.hoursPerDay, holidays: [...toHolidaySet(holidays)], logged, items };
}

export async function saveCompletionTime(
  target: CompletionTarget,
  rows: { date: string; hours: number }[],
  note: string
): Promise<{ error?: string }> {
  const found = await resolveTarget(target);
  if ("error" in found) return { error: found.error };
  const { session } = found;
  const today = taipeiTodayIso();

  const dates = new Set<string>();
  let total = 0;
  for (const row of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date > today || dates.has(row.date)) return { error: "日期不正確" };
    if (!Number.isFinite(row.hours) || row.hours <= 0 || !Number.isInteger(row.hours * 4)) {
      return { error: "時數要大於 0,以 0.25 小時為單位" };
    }
    dates.add(row.date);
    total += row.hours;
  }
  if (total > MAX_COMPLETION_HOURS) return { error: `一次最多填 ${MAX_COMPLETION_HOURS} 小時` };
  if (rows.length === 0) {
    return (await loggedOnTarget(found)).total > 0 ? {} : { error: "請填寫花費的工時" };
  }
  const logged = await myHoursByDate(session.userId, today);
  const over = rows.find((row) => (logged[row.date] ?? 0) + row.hours > DAILY_LIMIT_HOURS);
  if (over) return { error: `${over.date} 加上這次會超過一天的 24 小時` };

  const exempt = await isTimesheetExempt(session.userId);
  const decided = exempt ? { decidedAt: new Date(), decisionNote: EXEMPT_DECISION_NOTE } : {};
  const status = exempt ? ("APPROVED" as const) : ("PENDING" as const);
  const text = note.trim() || null;

  if (found.kind === "riskTodo") {
    await prisma.activityTimeEntry.createMany({
      data: rows.map((row) => ({
        userId: session.userId,
        date: row.date,
        hours: row.hours,
        categoryId: found.categoryId,
        note: text,
        riskEntryId: found.riskId,
        riskTodoId: found.todoId,
        boardId: found.boardId,
        status,
        ...decided,
      })),
    });
    if (!exempt) await notifyActivityApprovalNeeded(session.userId, found.boardId);
  } else {
    await prisma.timeEntry.createMany({
      data: rows.map((row) => ({
        itemId: found.itemId,
        todoItemId: found.kind === "itemTodo" ? found.todoId : null,
        userId: session.userId,
        date: row.date,
        hours: row.hours,
        note: text,
        status,
        ...decided,
      })),
    });
    if (!exempt) await notifyTimeApprovalNeeded(session.userId, [found.groupId]);
  }

  revalidatePath(`/boards/${found.boardId}`);
  revalidatePath("/timesheet");
  revalidatePath("/approvals");
  return {};
}
