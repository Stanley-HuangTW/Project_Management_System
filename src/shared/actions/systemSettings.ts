"use server";

import { revalidatePath } from "next/cache";
import { Prisma, type GanttDurationMode, type NotificationType } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAdmin } from "@/shared/lib/permissions";
import { logAudit } from "@/shared/lib/activityLog";
import { ALL_NOTIFICATION_TYPES } from "@/shared/lib/notificationTypes";
import { clampLevels } from "@/shared/lib/approvalLevels";
import { UserError } from "@/shared/lib/userError";

export async function getSystemSettings() {
  const settings = await prisma.systemSettings.findUnique({ where: { id: "global" } });
  if (settings) return settings;
  return {
    id: "global",
    emailNotificationsEnabled: false,
    enabledNotificationTypes: ALL_NOTIFICATION_TYPES,
    levelColors: [] as string[],
    ganttDurationMode: "BUSINESS" as GanttDurationMode,
    ganttOverdueColor: "#e2445c",
    ganttCompletedColor: "#9ca3af",
    ganttInProgressColor: "#00c875",
    ganttPausedColor: "#fdab3d",
    predReadyColor: "#00c875",
    predWaitingColor: "#fdab3d",
    predBlockedColor: "#e2445c",
    issueDayMode: "WORKDAY" as const,
    issueEmailNotify: false,
    issueStuckDays: 3,
    issueFlowEmail: false,
    issueApprovalLevels: 1,
    hoursPerDay: 8,
    workingDaysPerMonth: 21,
    ownerDefaultAllocationPct: 2,
    defaultColumns: null as Prisma.JsonValue,
    bomDefaultColumns: null as Prisma.JsonValue,
    weeklyReportEnabled: false,
    weeklyReportDow: 1,
    weeklyReportHour: 6,
    weeklyReportMinute: 0,
    weeklyReportRangeStartDow: 3,
    weeklyReportRangeEndDow: 2,
    weeklyReportDayEndHour: 18,
    weeklyReportDayEndMinute: 0,
    weeklyReportLastRunWeek: null as string | null,
    weeklyReportLastRunAt: null as Date | null,
    weeklyReportLastRunNote: null as string | null,
    weeklyReportReminderHours: 0,
    weeklyReportReminderLastWeek: null as string | null,
    backupEnabled: false,
    backupFrequency: "DAILY",
    backupDow: 1,
    backupHour: 3,
    backupMinute: 0,
    backupRetentionDays: 60,
    backupLastRunDate: null as string | null,
    archiveEnabled: false,
    archiveEvery: 1,
    archiveUnit: "MONTH",
    archiveStartDate: null as string | null,
    archiveHour: 3,
    archiveMinute: 30,
    archiveLastRunDate: null as string | null,
    archiveLastError: null as string | null,
    leaveApprovalLevels: 1,
    timesheetApprovalLevels: 1,
    budgetViewOrgNodeIds: [] as string[],
    updatedAt: new Date(),
  };
}

/** 一天算幾小時 — the factor that turns "50% for 10 days" into hours, and
 *  therefore into money. */
export async function setHoursPerDay(hours: number) {
  const session = await requireSession();
  requireBoardAdmin(session.role);
  if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
    throw new UserError("每日工時必須在 1 到 24 之間");
  }
  const value = Math.round(hours);
  const before = await getSystemSettings();
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", hoursPerDay: value },
    update: { hoursPerDay: value },
  });
  // 這是把「50% 排 10 天」換算成小時、再換算成錢的係數。
  await logAudit("SETTINGS", session.userId, `每日工時:${before.hoursPerDay} → ${value} 小時`);
  revalidatePath("/settings");
}

/** 簽核層級:請假、工時的「主管這一條路」要幾階主管都同意(1 = 只要直屬主管)。 */
export async function setApprovalLevels(levels: { leave: number; timesheet: number }) {
  const session = await requireSession();
  requireBoardAdmin(session.role);
  const leave = clampLevels(levels.leave);
  const timesheet = clampLevels(levels.timesheet);
  const before = await getSystemSettings();
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", leaveApprovalLevels: leave, timesheetApprovalLevels: timesheet },
    update: { leaveApprovalLevels: leave, timesheetApprovalLevels: timesheet },
  });
  await logAudit(
    "SETTINGS",
    session.userId,
    `簽核層級:請假 ${before.leaveApprovalLevels} → ${leave} 階、工時 ${before.timesheetApprovalLevels} → ${timesheet} 階`
  );
  revalidatePath("/settings");
  revalidatePath("/approvals");
}

export async function setEmailNotificationsEnabled(enabled: boolean) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", emailNotificationsEnabled: enabled },
    update: { emailNotificationsEnabled: enabled },
  });
  await logAudit("SETTINGS", session.userId, `Email 通知${enabled ? "開啟" : "關閉"}`);

  revalidatePath("/settings");
}

/** 管理者決定這套系統要啟用哪些通知類型——關掉的類型不管使用者個人怎麼
 *  設定,站內與 email 都不會再產生(見 notify.ts 的 filterInAppRecipients/
 *  notifyEmailIfNeeded)。 */
export async function setEnabledNotificationTypes(types: NotificationType[]) {
  const session = await requireSession();
  requireBoardAdmin(session.role);

  const unique = ALL_NOTIFICATION_TYPES.filter((t) => types.includes(t));
  await prisma.systemSettings.upsert({
    where: { id: "global" },
    create: { id: "global", enabledNotificationTypes: unique },
    update: { enabledNotificationTypes: unique },
  });
  await logAudit("SETTINGS", session.userId, `通知類型設定已更新:啟用 ${unique.join("、")}`);

  revalidatePath("/settings");
}
