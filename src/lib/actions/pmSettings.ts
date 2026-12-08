"use server";

import { revalidatePath } from "next/cache";
import { Prisma, type GanttDurationMode } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAdmin } from "@/shared/lib/permissions";
import { logAudit } from "@/shared/lib/activityLog";
import { MAX_REMINDER_HOURS } from "@/lib/weeklyReminder";
import { BUILT_IN_DEFAULT_COLUMNS, parseDefaultColumns, type DefaultColumn } from "@/lib/defaultColumns";
import { BUILT_IN_BOM_COLUMNS, parseBomColumns, validateBomColumns, type BomColumnDef } from "@/lib/bomColumns";
import { UserError } from "@/shared/lib/userError";
import { getSystemSettings } from "@/shared/actions/systemSettings";

const DOW_LABELS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];

/** 新看板預設欄位, as the settings card shows them. Always a usable list —
 *  the built-in one when nobody has configured anything. */
export async function listDefaultBoardColumns(): Promise<{
  columns: DefaultColumn[];
  /** False while the built-in list is what new boards get. */
  configured: boolean;
}> {
  const settings = await getSystemSettings();
  return {
    columns: parseDefaultColumns(settings.defaultColumns),
    configured: Array.isArray(settings.defaultColumns) && settings.defaultColumns.length > 0,
  };
}

/**
 * 新看板要帶哪些欄位。
 *
 * Copied off a board that is already laid out the way this company's projects
 * actually look, rather than typed in field by field — that is how anyone
 * actually knows what they want, and it keeps the option lists (Type/Status/
 * Link) identical to the board they came from instead of subtly different.
 *
 * Existing boards are not touched. A board's columns hold its data; rewriting
 * them to match a new default would destroy it.
 */
export async function setDefaultBoardColumnsFromBoard(boardId: string) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      name: true,
      columns: { orderBy: { order: "asc" }, select: { name: true, type: true, options: true } },
    },
  });
  if (!board) throw new UserError("找不到看板");
  if (board.columns.length === 0) throw new UserError("這個看板沒有欄位可以複製");

  const columns = parseDefaultColumns(board.columns);
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", defaultColumns: columns as Prisma.InputJsonValue },
    update: { defaultColumns: columns as Prisma.InputJsonValue },
  });
  await logAudit(
    "SETTINGS",
    session.userId,
    `新看板預設欄位改為複製自「${board.name}」(${columns.length} 個欄位:${columns.map((c) => c.name).join("、")})`
  );

  revalidatePath("/settings");
  return columns;
}

/** 恢復內建的那一份 — new boards go back to the standard column set. */
export async function resetDefaultBoardColumns() {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", defaultColumns: Prisma.DbNull },
    update: { defaultColumns: Prisma.DbNull },
  });
  await logAudit("SETTINGS", session.userId, "新看板預設欄位恢復為內建的那一份");

  revalidatePath("/settings");
  return BUILT_IN_DEFAULT_COLUMNS;
}

/** BOM 欄位的系統預設,設定卡片用:沒有自己設定的看板都沿用它。沒設定過就是內建的欄位。 */
export async function listBomDefaultColumns(): Promise<{ columns: BomColumnDef[]; configured: boolean }> {
  await requireSession();
  const settings = await getSystemSettings();
  const parsed = parseBomColumns(settings.bomDefaultColumns);
  return { columns: parsed ?? BUILT_IN_BOM_COLUMNS, configured: parsed !== null };
}

/** 存 BOM 欄位的系統預設。已經有自己設定的看板不受影響,其他看板立刻沿用新的。 */
export async function saveBomDefaultColumns(columns: unknown): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") return { error: "權限不足:僅管理者可以設定 BOM 欄位的預設" };
  const checked = validateBomColumns(columns);
  if ("error" in checked) return { error: checked.error };

  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", bomDefaultColumns: checked.value as unknown as Prisma.InputJsonValue },
    update: { bomDefaultColumns: checked.value as unknown as Prisma.InputJsonValue },
  });
  await logAudit("SETTINGS", session.userId, `BOM 欄位的系統預設已更新(${checked.value.filter((c) => c.visible).length} 個顯示的欄位)`);
  revalidatePath("/settings");
  revalidatePath("/boards");
  return {};
}

/** BOM 欄位的系統預設恢復成內建的。 */
export async function resetBomDefaultColumns(): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") return { error: "權限不足:僅管理者可以設定 BOM 欄位的預設" };
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", bomDefaultColumns: Prisma.DbNull },
    update: { bomDefaultColumns: Prisma.DbNull },
  });
  await logAudit("SETTINGS", session.userId, "BOM 欄位的系統預設恢復為內建的");
  revalidatePath("/settings");
  revalidatePath("/boards");
  return {};
}

/** 一個人月算幾個工作天 — 把月薪換算成時薪、把人月換算成工時的係數。 */
export async function setWorkingDaysPerMonth(days: number) {
  const session = await requireSession();
  requireBoardAdmin(session.role);
  if (!Number.isFinite(days) || days < 1 || days > 31) {
    throw new UserError("每月工作天數必須在 1 到 31 之間");
  }
  const value = Math.round(days);
  const before = await getSystemSettings();
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", workingDaysPerMonth: value },
    update: { workingDaysPerMonth: value },
  });
  await logAudit(
    "SETTINGS",
    session.userId,
    `每月工作天數:${before.workingDaysPerMonth} → ${value} 天`
  );
  revalidatePath("/settings");
}

/** 只掛在負責人欄位、沒有人員分配的工作項,算那位負責人幾 % 的工作量。0 = 不算。 */
export async function setOwnerDefaultAllocationPct(pct: number) {
  const session = await requireSession();
  requireBoardAdmin(session.role);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new UserError("預設工作量必須在 0 到 100 之間");
  }
  const value = Math.round(pct);
  const before = await getSystemSettings();
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", ownerDefaultAllocationPct: value },
    update: { ownerDefaultAllocationPct: value },
  });
  await logAudit(
    "SETTINGS",
    session.userId,
    `負責人預設工作量:${before.ownerDefaultAllocationPct}% → ${value}%`
  );
  revalidatePath("/settings");
  revalidatePath("/dashboard");
}

/** 專案週報分發的排程時間(星期幾、幾點幾分,見 weeklyReportTick 那條路)與週報涵蓋的日期範圍。 */
export async function setWeeklyReportSchedule(schedule: {
  enabled: boolean;
  dow: number;
  hour: number;
  minute: number;
  /** 週報範圍從星期幾開始、到星期幾結束(0=週日 … 6=週六)。 */
  rangeStartDow: number;
  rangeEndDow: number;
  /** 一天什麼時候算結束(台北時間)。範圍的最後一天要過了這個時刻才算結束,週報才報到那一天。 */
  dayEndHour: number;
  dayEndMinute: number;
  /** 週報產生前幾小時寄信提醒各單位同仁更新工作事項。0 = 不提醒。 */
  reminderHours: number;
}): Promise<{ error?: string }> {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  if (schedule.dow < 0 || schedule.dow > 6) return { error: "星期幾不合法" };
  if (!Number.isInteger(schedule.reminderHours) || schedule.reminderHours < 0 || schedule.reminderHours > MAX_REMINDER_HOURS) {
    return { error: `提醒時間要是 0 到 ${MAX_REMINDER_HOURS} 小時(0 = 不提醒)` };
  }
  if (schedule.hour < 0 || schedule.hour > 23) return { error: "小時不合法" };
  if (schedule.minute < 0 || schedule.minute > 59) return { error: "分鐘不合法" };
  if (!Number.isInteger(schedule.dayEndHour) || schedule.dayEndHour < 0 || schedule.dayEndHour > 23) return { error: "一天結束時間的小時不合法" };
  if (!Number.isInteger(schedule.dayEndMinute) || schedule.dayEndMinute < 0 || schedule.dayEndMinute > 59) return { error: "一天結束時間的分鐘不合法" };
  for (const dow of [schedule.rangeStartDow, schedule.rangeEndDow]) {
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) return { error: "週報範圍的星期幾不合法" };
  }

  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: {
      id: "global",
      weeklyReportEnabled: schedule.enabled,
      weeklyReportDow: schedule.dow,
      weeklyReportHour: schedule.hour,
      weeklyReportMinute: schedule.minute,
      weeklyReportRangeStartDow: schedule.rangeStartDow,
      weeklyReportRangeEndDow: schedule.rangeEndDow,
      weeklyReportDayEndHour: schedule.dayEndHour,
      weeklyReportDayEndMinute: schedule.dayEndMinute,
      weeklyReportReminderHours: schedule.reminderHours,
    },
    update: {
      weeklyReportEnabled: schedule.enabled,
      weeklyReportDow: schedule.dow,
      weeklyReportHour: schedule.hour,
      weeklyReportMinute: schedule.minute,
      weeklyReportRangeStartDow: schedule.rangeStartDow,
      weeklyReportRangeEndDow: schedule.rangeEndDow,
      weeklyReportDayEndHour: schedule.dayEndHour,
      weeklyReportDayEndMinute: schedule.dayEndMinute,
      weeklyReportReminderHours: schedule.reminderHours,
    },
  });
  await logAudit(
    "SETTINGS",
    session.userId,
    `${
      schedule.enabled
        ? `專案週報排程設定為每${DOW_LABELS[schedule.dow]} ${String(schedule.hour).padStart(2, "0")}:${String(schedule.minute).padStart(2, "0")}`
        : "專案週報排程關閉"
    },週報範圍${DOW_LABELS[schedule.rangeStartDow]}到${DOW_LABELS[schedule.rangeEndDow]},${
      schedule.reminderHours > 0 ? `產生前 ${schedule.reminderHours} 小時寄信提醒同仁更新工作事項` : "不寄提醒信"
    }`
  );
  revalidatePath("/settings");
  return {};
}

/**
 * 階層顏色 and 計算方式 used to be per-board settings; they're app-wide now.
 * A write here also broadcasts to every Board's own copy of the field, so
 * the many existing places that read board.levelColors/board.ganttDurationMode
 * don't need to change — they just always see the current global value.
 */
export async function setLevelColors(colors: string[]) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  await prisma.$transaction([
    prisma.systemSettings.upsert({
      where: { id: "global" },
      create: { id: "global", levelColors: colors },
      update: { levelColors: colors },
    }),
    prisma.board.updateMany({ data: { levelColors: colors } }),
  ]);
  await logAudit("SETTINGS", session.userId, `階層顏色更新(${colors.filter(Boolean).length} 層有設定)`);

  revalidatePath("/settings");
  revalidatePath("/boards/[boardId]", "page");
}

export async function setGanttDurationMode(mode: GanttDurationMode) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  await prisma.$transaction([
    prisma.systemSettings.upsert({
      where: { id: "global" },
      create: { id: "global", ganttDurationMode: mode },
      update: { ganttDurationMode: mode },
    }),
    prisma.board.updateMany({ data: { ganttDurationMode: mode } }),
  ]);
  // 這一個開關會改變每一張甘特圖的結束日怎麼算出來。
  await logAudit(
    "SETTINGS",
    session.userId,
    `甘特圖計算方式改為${mode === "BUSINESS" ? "工作天" : "日曆天"}`
  );

  revalidatePath("/settings");
  revalidatePath("/boards/[boardId]", "page");
}

/**
 * Colors for the Gantt task-name text, by status: 逾期 (overdue, past its
 * end date and not done), 完成 (done), 實作中 (in progress, started but not
 * yet overdue/done), 暫停 (paused, beats overdue). 尚未處理 (not started) deliberately has no color here —
 * it just gets the theme's normal text color.
 */
export async function setGanttStatusColors(colors: {
  overdue: string;
  completed: string;
  inProgress: string;
  paused: string;
}) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  const data = {
    ganttOverdueColor: colors.overdue,
    ganttCompletedColor: colors.completed,
    ganttInProgressColor: colors.inProgress,
    ganttPausedColor: colors.paused,
  };

  await prisma.$transaction([
    prisma.systemSettings.upsert({
      where: { id: "global" },
      create: { id: "global", ...data },
      update: data,
    }),
    prisma.board.updateMany({ data }),
  ]);
  await logAudit(
    "SETTINGS",
    session.userId,
    `甘特圖項目名稱顏色更新:逾期 ${colors.overdue}、完成 ${colors.completed}、實作中 ${colors.inProgress}、暫停 ${colors.paused}`
  );

  revalidatePath("/settings");
  revalidatePath("/boards/[boardId]", "page");
}

/**
 * Colors for the Pred lamp, by what the predecessor's own state means for the
 * item that depends on it: ready (predecessor done — this may start), waiting
 * (predecessor still running), blocked (predecessor overdue). Mirrored onto
 * every board the same way setGanttStatusColors does, so any view that
 * already loads the board can read them without another query.
 */
export async function setPredLampColors(colors: {
  ready: string;
  waiting: string;
  blocked: string;
}) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  const data = {
    predReadyColor: colors.ready,
    predWaitingColor: colors.waiting,
    predBlockedColor: colors.blocked,
  };

  await prisma.$transaction([
    prisma.systemSettings.upsert({
      where: { id: "global" },
      create: { id: "global", ...data },
      update: data,
    }),
    prisma.board.updateMany({ data }),
  ]);
  await logAudit(
    "SETTINGS",
    session.userId,
    `Pred 燈號顏色更新:可開始 ${colors.ready}、等待中 ${colors.waiting}、被卡住 ${colors.blocked}`
  );

  revalidatePath("/settings");
  revalidatePath("/boards/[boardId]", "page");
}
