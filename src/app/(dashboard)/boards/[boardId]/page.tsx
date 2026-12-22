import { asPickerUser } from "@/shared/lib/suspension";
import { deputyTeamIdsOf } from "@/lib/orgChartServer";
import { notFound } from "next/navigation";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { canAccessBoard } from "@/shared/lib/boardAccess";
import { boardWithDataArgs, type UserOption } from "@/shared/types/board";
import { BoardView } from "@/components/board/BoardView";
import { listHolidays } from "@/shared/lib/holidays";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import { applyVisibility } from "@/lib/applyVisibility";
import { loadDmScopeSettings } from "@/lib/dmScopeServer";
import { loadItemEventSummaries } from "@/lib/itemEventsServer";
import { loadProtoUnitsData } from "@/lib/protoUnitsServer";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { withoutItemCosts } from "@/lib/budgetAccess";
import { externalPredecessors } from "@/lib/externalPredecessors";
import { loadUiPrefs } from "@/lib/uiPrefsServer";

export default async function BoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ boardId: string }>;
  searchParams: Promise<{ highlight?: string; highlightAt?: string; highlightTab?: string; openAction?: string; view?: string; risk?: string; riskTab?: string }>;
}) {
  const { boardId } = await params;
  const { highlight, highlightAt, highlightTab, openAction, view, risk, riskTab } = await searchParams;

  // 能同時問的一次問完:以前這一頁有十幾個一個接一個的 await(存取權、外部前置、Mantis、DM 範圍、預算可見、
  // 事件欄、樣機欄、代理人、系統設定、個人設定),每個都是一趟資料庫來回,加起來比最慢的那一個多出好幾倍。
  // 沒有存取權的人這些查詢白做了,但結果在檢查存取權之後才用,不會漏出去。
  const [session, board, users, resources, holidays] = await Promise.all([
    requireSession(),
    prisma.board.findUnique({
      where: { id: boardId },
      ...boardWithDataArgs,
    }),
    prisma.user.findMany({
      select: { id: true, name: true, supervisorId: true, avatarUrl: true, discipline: true, suspendedAt: true },
      orderBy: { name: "asc" },
    }),
    prisma.resource.findMany({ orderBy: { order: "asc" } }),
    listHolidays(),
  ]);

  if (!board) notFound();

  const [canAccess, externalPreds, mantis, dmScope, hidesBudget, deputyTeam, settings, uiPrefs] = await Promise.all([
    canAccessBoard(session, boardId),
    // 已經被指到的那幾個外部前置,連日期一起 —— 甘特圖要為它們畫一列,藍色虛線才有地方接。
    externalPredecessors(boardId),
    // 連了 MantisBT 的看板多一個「問題」分頁。
    prisma.mantisConnection.findUnique({ where: { boardId }, select: { id: true } }),
    loadDmScopeSettings(),
    hideBudgetOn(boardId, session),
    deputyTeamIdsOf(session.userId),
    getSystemSettings(),
    session.impersonatorId ? Promise.resolve(null) : loadUiPrefs(session.userId),
  ]);
  if (!canAccess) notFound();
  const hasMantis = !!mantis;

  // Resources (tools, external vendors) can be set as an item's 負責人
  // alongside real Users, so they're merged into the same assignee list —
  // but only here for board views, not in dashboards/workload/notifications.
  const assignees: UserOption[] = [
    ...users.map(asPickerUser),
    ...resources.map((r) => ({
      id: r.id,
      name: r.category ? `${r.name} (${r.category})` : r.name,
      supervisorId: null,
      avatarUrl: null,
      isResource: true,
    })),
  ];

  // Private groups and items the caller is not on never reach the client.
  const visibleBoard = applyVisibility(board, session, dmScope);
  // 看不到預算的人,項目上填的直接費用(預算、實際)也不送到瀏覽器。
  const shownBoard = hidesBudget ? { ...visibleBoard, items: visibleBoard.items.map(withoutItemCosts) } : visibleBoard;
  const visibleIds = new Set(visibleBoard.items.map((i) => i.id));
  const [eventSummaries, protoUnits] = await Promise.all([
    // 表格最右邊三欄(進行中時間、完成時間、更新記錄)的資料——只給看得到的項目。
    loadItemEventSummaries([boardId], visibleIds),
    // 「使用樣機」欄:這個看板可選的樣機,以及每個工作項用到哪幾台(只給看得到的項目)。
    loadProtoUnitsData(boardId, visibleIds),
  ]);

  return (
    <BoardView
      board={shownBoard}
      users={assignees}
      userRole={session.role}
      currentUserId={session.userId}
      highlightItemId={highlight ?? null}
      highlightNonce={highlightAt ?? null}
      highlightTab={highlightTab ?? null}
      initialView={view ?? (risk ? "risks" : null)}
      openRiskId={risk ?? null}
      openRiskTab={riskTab ?? null}
      openAction={openAction ?? null}
      holidays={holidays}
      externalPreds={externalPreds}
      hasMantis={hasMantis}
      eventSummaries={eventSummaries}
      protoUnits={protoUnits}
      deputyTeam={deputyTeam}
      ownerDefaultPct={settings.ownerDefaultAllocationPct}
      memory={uiPrefs?.boards?.[boardId] ?? null}
    />
  );
}
