import { asPickerUser } from "@/shared/lib/suspension";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";
import { archiveUnitOf } from "@/lib/archiveSchedule";
import { listBomDefaultColumns, listDefaultBoardColumns } from "@/lib/actions/pmSettings";
import { listHolidays } from "@/shared/lib/holidays";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { getWorkloadThreshold } from "@/lib/actions/workloadThreshold";
import { listPrograms, type ProgramRow } from "@/lib/actions/program";
import { listProgramReportSubscriptions } from "@/lib/actions/programReportSubscription";
import { loadOrgUnits } from "@/shared/lib/orgUnitsServer";
import { loadOrgNodes } from "@/shared/lib/orgNodesServer";
import { loadDmScopeSettings } from "@/lib/dmScopeServer";
import { SystemSettingsForm } from "@/components/settings/SystemSettingsForm";
import { IssueSettingsCard } from "@/systems/issues/components/settings/IssueSettingsCard";

export default async function SettingsPage() {
  const session = await requireSession();
  const isAdmin = session.role === "ADMIN";

  // Non-admins still reach this page for 看板分享設定 alone (they can only
  // manage sharing for boards they own — see requireBoardOwnerOrAdmin) —
  // every other section below is admin-only and gated inside the form.
  const [settings, holidays, workloadThreshold, boards, users] = await Promise.all([
    getSystemSettings(),
    listHolidays(),
    getWorkloadThreshold(),
    prisma.board.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        ownerId: true,
        visibility: true,
        columns: true,
        ganttStartColumnId: true,
        ganttDurationColumnId: true,
        ganttEndColumnId: true,
        predColumnId: true,
        linkColumnId: true,
        lagColumnId: true,
        typeColumnId: true,
        manualStartColumnId: true,
        manualDurationColumnId: true,
        reportStatusColumnId: true,
        reportNotStartedOptionIds: true,
        reportPlannedOptionIds: true,
        reportPausedOptionIds: true,
        reportStuckOptionIds: true,
        reportDoneOptionIds: true,
        baselineCapturedAt: true,
        programId: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      select: { id: true, name: true, supervisorId: true, avatarUrl: true, suspendedAt: true },
      orderBy: { name: "asc" },
    }),
  ]);

  // listPrograms/listProgramReportSubscriptions are admin-only and throw
  // otherwise; the cards are not rendered for a non-admin anyway.
  const programs: ProgramRow[] = isAdmin ? await listPrograms() : [];
  const programReportSubscriptions = isAdmin ? await listProgramReportSubscriptions() : [];
  const defaults = await listDefaultBoardColumns();
  const bomDefaults = await listBomDefaultColumns();

  const sharingBoards = isAdmin ? boards : boards.filter((b) => b.ownerId === session.userId);

  return (
    <div className="p-6">
      <h1 className="mb-4 text-lg font-semibold text-neutral-900 dark:text-neutral-100">系統設定</h1>
      <SystemSettingsForm
        orgUnits={await loadOrgUnits()}
        orgNodes={await loadOrgNodes()}
        dmScopes={await loadDmScopeSettings()}
        isAdmin={isAdmin}
        emailNotificationsEnabled={settings.emailNotificationsEnabled}
        enabledNotificationTypes={settings.enabledNotificationTypes}
        ganttDurationMode={settings.ganttDurationMode}
        systemCards={<IssueSettingsCard dayMode={settings.issueDayMode} emailNotify={settings.issueEmailNotify} />}
        hoursPerDay={settings.hoursPerDay}
        workingDaysPerMonth={settings.workingDaysPerMonth}
        ownerDefaultAllocationPct={settings.ownerDefaultAllocationPct}
        approvalLevels={{ leave: settings.leaveApprovalLevels, timesheet: settings.timesheetApprovalLevels }}
        budgetViewOrgNodeIds={settings.budgetViewOrgNodeIds}
        levelColors={settings.levelColors}
        ganttStatusColors={{
          overdue: settings.ganttOverdueColor,
          completed: settings.ganttCompletedColor,
          inProgress: settings.ganttInProgressColor,
          paused: settings.ganttPausedColor,
        }}
        predLampColors={{
          ready: settings.predReadyColor,
          waiting: settings.predWaitingColor,
          blocked: settings.predBlockedColor,
        }}
        holidays={holidays}
        workloadThreshold={workloadThreshold}
        ganttMappingBoards={boards}
        baselineBoards={boards}
        programs={programs}
        programBoards={boards.map((b) => ({ id: b.id, name: b.name, programId: b.programId }))}
        programReportSubscriptions={programReportSubscriptions}
        weeklyReportSchedule={{
          enabled: settings.weeklyReportEnabled,
          dow: settings.weeklyReportDow,
          hour: settings.weeklyReportHour,
          minute: settings.weeklyReportMinute,
          rangeStartDow: settings.weeklyReportRangeStartDow,
          rangeEndDow: settings.weeklyReportRangeEndDow,
          dayEndHour: settings.weeklyReportDayEndHour,
          dayEndMinute: settings.weeklyReportDayEndMinute,
          reminderHours: settings.weeklyReportReminderHours,
        }}
        todayIso={taipeiTodayIso()}
        weeklyReportLastRun={
          settings.weeklyReportLastRunAt && settings.weeklyReportLastRunNote
            ? { at: settings.weeklyReportLastRunAt.toISOString(), note: settings.weeklyReportLastRunNote }
            : null
        }
        backupSchedule={{
          enabled: settings.backupEnabled,
          frequency: settings.backupFrequency === "WEEKLY" ? "WEEKLY" : "DAILY",
          dow: settings.backupDow,
          hour: settings.backupHour,
          minute: settings.backupMinute,
          retentionDays: settings.backupRetentionDays,
        }}
        archive={{
          schedule: {
            enabled: settings.archiveEnabled,
            every: settings.archiveEvery,
            unit: archiveUnitOf(settings.archiveUnit),
            startDate: settings.archiveStartDate,
            hour: settings.archiveHour,
            minute: settings.archiveMinute,
          },
          lastRunDate: settings.archiveLastRunDate,
          lastError: settings.archiveLastError,
          now: taipeiDateTime(new Date()),
        }}
        reportSettingsBoards={boards}
        defaultColumnsBoards={boards.map((b) => ({
          id: b.id,
          name: b.name,
          columnCount: b.columns.length,
        }))}
        defaultColumns={defaults.columns}
        defaultColumnsConfigured={defaults.configured}
        bomDefaultColumns={bomDefaults.columns}
        bomDefaultColumnsConfigured={bomDefaults.configured}
        statusColorBoards={sharingBoards.map((b) => ({
          id: b.id,
          name: b.name,
          columns: b.columns.map((c) => ({ id: c.id, name: c.name, type: c.type, options: c.options })),
          reportStatusColumnId: b.reportStatusColumnId,
        }))}
        sharingBoards={sharingBoards}
        users={users.map(asPickerUser)}
      />
    </div>
  );
}
