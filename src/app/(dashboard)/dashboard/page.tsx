import { asPickerUser } from "@/shared/lib/suspension";
import Link from "next/link";
import { cookies } from "next/headers";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { boardWithDataArgs } from "@/shared/types/board";
import { accessibleBoardWhere } from "@/shared/lib/boardAccess";
import { DueListsSection } from "@/components/dashboard/DueListsSection";
import { TodoDeadlinesSection } from "@/components/dashboard/TodoDeadlinesSection";
import { OrderedSections } from "@/components/dashboard/OrderedSections";
import { DashboardOrderButton } from "@/components/dashboard/DashboardOrderButton";
import { DASHBOARD_SECTIONS, orderDashboardSections } from "@/lib/dashboardSections";
import { resolveActiveTab, sanitizeDashboardTabs, visibleSectionIds } from "@/lib/dashboardTabs";
import { DashboardTabsBar } from "@/components/dashboard/DashboardTabsBar";
import { mergeTodoDeadlines, riskTodoDeadlineEntries, taipeiClock, todoDeadlineEntries } from "@/lib/todoDeadline";
import { teamViewIdsOf } from "@/lib/orgChartServer";
import { canManageStructure } from "@/shared/lib/permissions";
import {
  computeTeamWorkload,
  computeMemberItemWorkloadForUsers,
  computeBoardProgressOverview,
  computeDashboardDueLists,
  computePersonalItems,
  type WorkloadPeriod,
  type MemberItemWorkloadEntry,
} from "@/lib/dashboard";
import { TeamWorkloadCard } from "@/components/dashboard/TeamWorkloadCard";
import { WorkloadDetailSection } from "@/components/dashboard/WorkloadDetailSection";
import { ProtoUsageSection } from "@/components/dashboard/ProtoUsageSection";
import { loadProtoUsage } from "@/lib/protoUsageServer";
import { PersonalItemsList } from "@/components/dashboard/PersonalItemsList";
import { OverAllocationCard } from "@/components/dashboard/OverAllocationCard";
import { BudgetAlertCard } from "@/components/dashboard/BudgetAlertCard";
import { DiskAlertCard } from "@/components/dashboard/DiskAlertCard";
import { readDiskLevel } from "@/lib/diskUsageServer";
import { budgetAlerts } from "@/lib/budgetAlerts";
import { computeCriticalPath } from "@/lib/criticalPath";
import { getWorkloadThreshold } from "@/lib/actions/workloadThreshold";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import {
  computeMemberTaskBreakdown,
  computeWeekColumns,
  computeMemberWeeklyLoad,
  type MemberTask,
} from "@/lib/workload";
import { buildSupervisorParentTree, buildFullParentTree } from "@/lib/parentTaskTree";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";
import { applyVisibilityToBoards } from "@/lib/applyVisibility";
import { loadDmScopeSettings } from "@/lib/dmScopeServer";
import { loadItemEventSummaries } from "@/lib/itemEventsServer";
import { leaveDaysByUser } from "@/lib/actions/leave";
import { DashboardBoardFilter } from "@/components/dashboard/DashboardBoardFilter";
import { OpenRisksCard } from "@/components/dashboard/OpenRisksCard";
import { loadOpenRiskRows } from "@/lib/dashboardRisksServer";
import {
  DASHBOARD_BOARD_COOKIE,
  decodeBoardCookie,
  parseBoardParam,
  resolveBoardFilter,
} from "@/lib/dashboardBoardFilter";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ board?: string | string[]; tab?: string | string[] }>;
}) {
  const session = await requireSession();
  const { board: boardParam, tab: tabParam } = await searchParams;
  const savedBoardIds = decodeBoardCookie(session.userId, (await cookies()).get(DASHBOARD_BOARD_COOKIE)?.value);

  const [allBoards, userRows, managedResources, holidayRows] = await Promise.all([
    prisma.board.findMany({
      where: accessibleBoardWhere(session),
      ...boardWithDataArgs,
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findMany({
      select: { id: true, name: true, supervisorId: true, avatarUrl: true, suspendedAt: true },
      orderBy: { name: "asc" },
    }),
    prisma.resource.findMany({
      where: { managerId: { not: null } },
      select: { id: true, name: true, managerId: true },
    }),
    listHolidays(),
  ]);
  const holidays = toHolidaySet(holidayRows);
  // 停用帳號:名字後面標「(停用)」、新指派的選單不列。
  const users = userRows.map(asPickerUser);

  // 下面這些查詢彼此不相干:先全部發出去(各自在資料庫那邊同時跑),要用的時候再 await 拿結果。
  // 以前是用到才一個接一個等,十幾趟資料庫來回排成一條,儀表板大部分的時間是在等這個。
  const dmScopeP = loadDmScopeSettings();
  const teamP = teamViewIdsOf(session, users);
  const settingsP = getSystemSettings();
  const thresholdP = getWorkloadThreshold();
  const meP = prisma.user.findUnique({ where: { id: session.userId }, select: { dashboardOrder: true, dashboardTabs: true } });
  const diskP = session.role === "ADMIN" ? readDiskLevel() : Promise.resolve(null);
  const budgetAlertsP = budgetAlerts(session);
  const leaveDaysP = leaveDaysByUser();

  // Everything below counts, colours and lists items; none of it may count
  // an item this person is not allowed to see.
  const visibleBoards = applyVisibilityToBoards(allBoards, session, await dmScopeP);
  // 看板篩選可以複選,而且記住上次選的(網址有 ?board= 時以網址為準)。沒選 = 全部看板。
  const filterBoardIds = resolveBoardFilter({
    urlIds: parseBoardParam(boardParam),
    savedIds: savedBoardIds,
    accessibleIds: allBoards.map((b) => b.id),
  });
  const boards = filterBoardIds.length ? visibleBoards.filter((b) => filterBoardIds.includes(b.id)) : visibleBoards;

  // 跟看板項目有關的查詢也先發出去,接下來的幾個大計算(CPU)跑的時候它們在資料庫那邊同時進行。
  const visibleItemIds = boards.flatMap((b) => b.items.map((i) => i.id));
  const eventSummariesP = loadItemEventSummaries(boards.map((b) => b.id), new Set(visibleItemIds));
  const todoRowsP = visibleItemIds.length
    ? prisma.todoItem.findMany({
        where: { done: false, dueDate: { not: null }, itemId: { in: visibleItemIds } },
        select: { id: true, itemId: true, text: true, dueDate: true, done: true, createdById: true, assigneeId: true },
      })
    : Promise.resolve([]);
  const riskTodoRowsP = boards.length
    ? prisma.riskTodo.findMany({
        where: { done: false, dueDate: { not: null }, risk: { boardId: { in: boards.map((b) => b.id) } } },
        select: {
          id: true,
          riskId: true,
          text: true,
          dueDate: true,
          done: true,
          createdById: true,
          assigneeId: true,
          risk: { select: { title: true, kind: true, ownerId: true, boardId: true } },
        },
      })
    : Promise.resolve([]);
  const openRisksP = loadOpenRiskRows(boards);

  // A resource (tool/vendor) can be an item's 負責人 like a real user, but has
  // no login of its own — its 負責窗口 is the real user who tracks its work,
  // so items assigned to the resource should show up on that person's
  // dashboard as if they owned them directly.
  const resourceIdsByManager = new Map<string, string[]>();
  for (const r of managedResources) {
    const list = resourceIdsByManager.get(r.managerId!) ?? [];
    list.push(r.id);
    resourceIdsByManager.set(r.managerId!, list);
  }
  const userById = new Map(users.map((u) => [u.id, u.name]));
  for (const r of managedResources) userById.set(r.id, r.name);
  function withManagedResourceIds(userIds: string[]): string[] {
    return userIds.flatMap((id) => [id, ...(resourceIdsByManager.get(id) ?? [])]);
  }
  const isSupervisor = session.role === "SUPERVISOR";
  const isAdmin = session.role === "ADMIN";
  // 看團隊的資格:主管,或副主管(可代主管簽核的人)。副主管只多了「看」,指派權限(下面的 assignableUsers)不變。
  const team = await teamP;
  const hasTeam = team !== null;
  const teamMembers = team ? users.filter((u) => team.has(u.id) && u.id !== session.userId) : [];
  // Admins see the whole org's workload; supervisors see their own plus
  // their team's (they do real work too, not just oversight); plain members
  // only see their own — not everyone else's.
  const currentUser = users.find((u) => u.id === session.userId);
  const workloadScope = hasTeam
    ? currentUser
      ? [currentUser, ...teamMembers]
      : teamMembers
    : isAdmin
      ? users
      : users.filter((u) => u.id === session.userId);
  // Who a supervisor is allowed to hand new subtasks to from the dashboard —
  // their own team only, not the whole org.
  const assignableUsers = isSupervisor ? teamMembers : isAdmin ? users : [];

  const { ownerDefaultAllocationPct } = await settingsP;
  const teamWorkloadDay = computeTeamWorkload(boards, workloadScope, "day", holidays, ownerDefaultAllocationPct);
  const teamWorkloadWeek = computeTeamWorkload(boards, workloadScope, "week", holidays, ownerDefaultAllocationPct);
  const teamWorkloadMonth = computeTeamWorkload(boards, workloadScope, "month", holidays, ownerDefaultAllocationPct);
  const boardProgress = computeBoardProgressOverview(boards);
  // 本週完成:以實際切成完成的時間為準(只問看得到的項目)。
  const eventSummaries = await eventSummariesP;
  const completedAtByItem = Object.fromEntries(
    Object.entries(eventSummaries).flatMap(([id, s]) => (s.completedAt ? [[id, s.completedAt]] : []))
  );
  const { overdue, completedThisWeek, upcoming7, upcoming30 } = computeDashboardDueLists(
    boards,
    hasTeam
      ? withManagedResourceIds([session.userId, ...teamMembers.map((m) => m.id)])
      : isAdmin
        ? undefined
        : withManagedResourceIds([session.userId]),
    holidays,
    completedAtByItem
  );
  // 工作項目底下、有設期限而且還沒完成的待辦事項。範圍跟上面的到期清單一樣:自己、(主管)加團隊、(管理者)全部。
  const todoRows = await todoRowsP;
  const todoScope = hasTeam
    ? withManagedResourceIds([session.userId, ...teamMembers.map((m) => m.id)])
    : isAdmin
      ? undefined
      : withManagedResourceIds([session.userId]);
  // 風險 / 議題底下的待辦事項也要列(指定他處理、他是那一筆的負責人、或他自己寫的),不然指給他的待辦在儀表板上看不到。
  const riskTodoRows = await riskTodoRowsP;
  const todoDeadlines = mergeTodoDeadlines(
    todoDeadlineEntries(boards, todoRows, todoScope),
    riskTodoDeadlineEntries(boards, riskTodoRows, todoScope)
  );
  const personalItems = computePersonalItems(boards, [session.userId], userById, holidays);
  const myResourceIds = resourceIdsByManager.get(session.userId) ?? [];
  const myResourceItems = computePersonalItems(boards, myResourceIds, userById, holidays);
  const teamItems = hasTeam
    ? computePersonalItems(boards, withManagedResourceIds(teamMembers.map((m) => m.id)), userById, holidays)
    : [];

  const workloadThreshold = await thresholdP;
  const workloadScopeIds = workloadScope.map((u) => u.id);
  const memberTasksMap = computeMemberTaskBreakdown(boards, workloadScopeIds, holidays, ownerDefaultAllocationPct);
  // Admins aren't limited to delegating their own work — they can split a
  // subtask off any task in the full hierarchy. Supervisors get a tree of
  // the ancestor paths of tasks assigned to them or their team, so they can
  // pick any level of their team's work as the new subtask's parent — a
  // supervisor with no assignments of their own still needs to be able to
  // add work under a team member's existing task.
  const parentTaskTree =
    session.role === "ADMIN"
      ? buildFullParentTree(visibleBoards, holidays)
      : buildSupervisorParentTree(boards, [session.userId, ...teamMembers.map((m) => m.id)], holidays);
  const weekColumns = computeWeekColumns(boards, holidays);
  const protoUsage = await loadProtoUsage(boards, weekColumns, holidays);
  const weeklyLoadMap =computeMemberWeeklyLoad(boards, workloadScopeIds, weekColumns, holidays, ownerDefaultAllocationPct);

  const tasksByUser: Record<string, MemberTask[]> = {};
  const weeklyLoadByUser: Record<string, number[]> = {};
  for (const id of workloadScopeIds) {
    tasksByUser[id] = memberTasksMap.get(id) ?? [];
    weeklyLoadByUser[id] = weeklyLoadMap.get(id) ?? [];
  }

  // Float per item, so 過度配置 can say which of someone's stacked tasks
  // could actually slip. Board-wide: a Pred can cross groups.
  const floatByItemId: Record<string, number> = {};
  for (const board of boards) {
    const linkColumn = board.columns.find((c) => c.id === board.linkColumnId);
    const floats = computeCriticalPath(
      board.items,
      {
        predColumnId: board.predColumnId,
        linkColumnId: board.linkColumnId,
        linkColumnOptions: linkColumn?.options,
        lagColumnId: board.lagColumnId,
        startColumnId: board.ganttStartColumnId,
        durationColumnId: board.ganttDurationColumnId,
        durationMode: board.ganttDurationMode,
      },
      holidays
    );
    for (const [id, value] of floats) floatByItemId[id] = value.totalFloat;
  }

  const memberItemWorkload: Record<string, Record<WorkloadPeriod, MemberItemWorkloadEntry[]>> = computeMemberItemWorkloadForUsers(
    boards,
    workloadScopeIds,
    holidays,
    ownerDefaultAllocationPct
  );

  // 區塊的先後順序是每個人自己排的(存在帳號上);沒排過的照預設。只列這個人真的看得到的區塊。
  const me = await meP;
  const dashboardOrder = me?.dashboardOrder ?? [];
  // 子類(分頁):每個人自己建、自己把區塊歸類;「全部」看到所有區塊。
  const dashboardTabs = sanitizeDashboardTabs(me?.dashboardTabs);
  const activeTab = resolveActiveTab(dashboardTabs, Array.isArray(tabParam) ? tabParam[0] : tabParam);
  const defaultSections = DASHBOARD_SECTIONS.filter(
    (section) =>
      (section.id !== "teamItems" || hasTeam) &&
      (section.id !== "protoUsage" || protoUsage.machines.length > 0) &&
      (section.id !== "myResourceItems" || myResourceIds.length > 0)
  ).map((section) => ({ id: section.id as string, label: section.label as string }));
  const orderedSectionRows = orderDashboardSections(defaultSections, dashboardOrder);

  // 伺服器磁碟快滿了:只給管理者看,放在可排序的區塊外面、最上面。
  const disk = await diskP;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">儀表板</h1>
        <div className="flex flex-wrap items-center gap-2">
          <DashboardOrderButton
            sections={orderedSectionRows}
            defaultSections={defaultSections}
            tabs={dashboardTabs}
            readOnlyReason={session.impersonatorId ? "你正在代操作別人的帳號,不能改對方的儀表板順序。" : undefined}
          />
          <DashboardBoardFilter
            key={filterBoardIds.join(",")}
            boards={allBoards.map((b) => ({ id: b.id, name: b.name }))}
            selectedIds={filterBoardIds}
          />
        </div>
      </div>

      <DashboardTabsBar tabs={dashboardTabs} activeId={activeTab?.id ?? null} />

      {disk && <DiskAlertCard level={disk.level} totalBytes={disk.totalBytes} freeBytes={disk.freeBytes} />}

      <OrderedSections order={dashboardOrder} only={visibleSectionIds(activeTab)}>

      {/* Above the workload cards on purpose: money that has already been
          committed is the one thing on this page nobody can undo later. */}
      <BudgetAlertCard key="budgetAlerts" alerts={await budgetAlertsP} />

      {/* 風險、議題(含 Mantis 同步來的)還沒結案的,讓使用者一眼看到還有哪些事沒做完。 */}
      <OpenRisksCard
        key="openRisks"
        rows={await openRisksP}
        relatedUserIds={hasTeam ? [session.userId, ...teamMembers.map((m) => m.id)] : [session.userId]}
        defaultAll={isAdmin}
      />

      <TeamWorkloadCard
        key="teamWorkload"
        title={hasTeam ? "我的團隊工作量總覽" : isAdmin ? "團隊工作量總覽" : "我的工作量總覽"}
        day={teamWorkloadDay}
        week={teamWorkloadWeek}
        month={teamWorkloadMonth}
        memberItemWorkload={memberItemWorkload}
      />

      <OverAllocationCard
        key="overAllocation"
        users={workloadScope.map((u) => ({ id: u.id, name: u.name }))}
        tasksByUser={tasksByUser}
        floatByItemId={floatByItemId}
        leaveDays={await leaveDaysP}
        allUsers={users}
        currentUserId={session.userId}
        userRole={session.role}
      />

      <WorkloadDetailSection
        key="workloadDetail"
        users={workloadScope.map((u) => ({ id: u.id, name: u.name }))}
        tasksByUser={tasksByUser}
        weeks={weekColumns}
        weeklyLoadByUser={weeklyLoadByUser}
        threshold={workloadThreshold}
        canCreateSubtask={canManageStructure(session.role)}
        parentTaskTree={parentTaskTree}
        allUsers={users}
        currentUserId={session.userId}
        userRole={session.role}
      />

      {protoUsage.machines.length > 0 && (
        <ProtoUsageSection
          key="protoUsage"
          title={`樣機使用時程(${protoUsage.machines.length} 台使用中)`}
          machines={protoUsage.machines}
          idle={protoUsage.idle}
          tasksByMachine={protoUsage.tasksByMachine}
          weeks={weekColumns}
          dailyLoadByMachine={protoUsage.dailyLoadByMachine}
          colors={workloadThreshold}
          showBoardName={new Set(protoUsage.machines.map((m) => m.boardId)).size > 1}
        />
      )}

      <section key="boardProgress">
        <h2 className="mb-3 text-sm font-semibold text-neutral-700 dark:text-neutral-100">看板進度總覽</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {boardProgress.map((b) => (
            <Link
              key={b.boardId}
              href={`/boards/${b.boardId}`}
              className="rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-4 hover:border-blue-300"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{b.boardName}</span>
                <span className="text-xs text-neutral-400 dark:text-neutral-500">{b.itemCount} 項目</span>
              </div>
              {b.avgProgress !== null && (
                <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full bg-blue-500"
                    style={{ width: `${Math.round(b.avgProgress * 100)}%` }}
                  />
                </div>
              )}
              {b.statusBreakdown.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {b.statusBreakdown
                    .filter((s) => s.count > 0)
                    .map((s) => (
                      <span
                        key={s.option.id}
                        className="rounded-full px-2 py-0.5 text-xs text-white"
                        style={{ backgroundColor: s.option.color }}
                      >
                        {s.option.label} {s.count}
                      </span>
                    ))}
                </div>
              )}
            </Link>
          ))}
          {boardProgress.length === 0 && (
            <p className="text-sm text-neutral-400 dark:text-neutral-500">尚無看板</p>
          )}
        </div>
      </section>

      <DueListsSection
        key="dueLists"
        overdue={overdue}
        completedThisWeek={completedThisWeek}
        upcoming7={upcoming7}
        upcoming30={upcoming30}
        allUsers={users}
        currentUserId={session.userId}
        userRole={session.role}
      />

      <TodoDeadlinesSection
        key="todoDeadlines"
        entries={todoDeadlines}
        today={taipeiClock(new Date()).date}
        allUsers={users}
        currentUserId={session.userId}
        userRole={session.role}
      />

      {hasTeam && (
        <section key="teamItems">
          <h2 className="mb-3 text-sm font-semibold text-neutral-700 dark:text-neutral-100">
            團隊項目({teamItems.length})
          </h2>
          <PersonalItemsList
            items={teamItems}
            showAssignees
            userRole={session.role}
            currentUserId={session.userId}
            users={users}
            assignableUsers={assignableUsers}
            emptyText="你的團隊目前沒有指派中的項目"
          />
        </section>
      )}

      <section key="myItems">
        <h2 className="mb-3 text-sm font-semibold text-neutral-700 dark:text-neutral-100">
          我的項目({personalItems.length})
        </h2>
        <PersonalItemsList
          items={personalItems}
          showAssignees={false}
          userRole={session.role}
          currentUserId={session.userId}
          users={users}
          assignableUsers={assignableUsers}
          emptyText="目前沒有指派給你的項目"
        />
      </section>

      {myResourceIds.length > 0 && (
        <section key="myResourceItems">
          <h2 className="mb-3 text-sm font-semibold text-neutral-700 dark:text-neutral-100">
            我負責窗口的資源的項目({myResourceItems.length})
          </h2>
          <PersonalItemsList
            items={myResourceItems}
            showAssignees
            userRole={session.role}
            currentUserId={session.userId}
            users={users}
            assignableUsers={assignableUsers}
            emptyText="你負責窗口的資源目前沒有指派中的項目"
          />
        </section>
      )}
      </OrderedSections>
    </div>
  );
}
