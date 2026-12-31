"use server";

import { doneData } from "@/lib/todoDone";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { attributeAudit } from "@/shared/lib/impersonation";
import { isValidDueDate } from "@/lib/todoDeadline";
import { assigneeName, suggestRiskAssignee } from "@/lib/todoAssigneeServer";
import { normalizeTodoText, type TodoNoteRow } from "@/lib/todoNote";
import { noteRowsByTodo } from "@/lib/todoNoteNames";
import { mergeOrder } from "@/lib/mergeOrder";
import { canCompleteRiskTodo, isRiskTodoCollaborator } from "@/lib/riskTodoRules";
import { loadOrgUnits } from "@/shared/lib/orgUnitsServer";

/**
 * 風險 / 議題的待辦事項。跟工作項的待辦事項同一個樣子(見 todo.ts):
 * 看得到那個看板的人都能新增、勾完成、改期限、刪;到期前一天、當天、逾期後各提醒一次(todoReminderServer)。
 * 進度更新才限負責人、建立者與審核人;待辦事項是大家一起的清單,跟工作項一樣不設限。
 * 只有兩件事不一樣:指定了處理者的,勾完成限處理者本人(管理者可以代勾),見 riskTodoRules;
 * 改處理者與刪除限這個看板的 PMD、Project Leader(與管理者)。
 */

export type RiskTodoRow = {
  id: string;
  text: string;
  done: boolean;
  /** 切成完成的時間與誰切的;沒完成(或舊資料沒紀錄)是 null。 */
  doneAt: string | null;
  doneByName: string | null;
  dueDate: string | null;
  assigneeId: string | null;
  /** 備註:可以有很多筆,每筆有自己的更新時間。 */
  notes: TodoNoteRow[];
  createdAt: string;
  /** 協作單位的代號,照單位清單的順序。 */
  unitCodes: string[];
  /** 目前這個人能不能勾完成 / 取消完成。 */
  canComplete: boolean;
  /** 目前這個人是協作單位的成員(可以直接填工時)。 */
  canLogTime: boolean;
  /** 目前這個人能不能改處理者、刪除(PMD / Project Leader / 管理者)。 */
  canManage: boolean;
};

/** 這筆風險所在的看板要進得去;回傳看板與標題(寫紀錄用),找不到回 null。 */
async function accessibleRisk(riskId: string) {
  const session = await requireSession();
  const risk = await prisma.riskEntry.findUnique({ where: { id: riskId }, select: { id: true, boardId: true, title: true } });
  if (!risk) return null;
  await requireBoardAccess(risk.boardId, session);
  return { session, risk };
}

/** 能改處理者與刪除的人:管理者,或這個看板任一分組的 PMD / Project Leader。 */
async function canManageTodos(session: { userId: string; role: string }, boardId: string): Promise<boolean> {
  if (session.role === "ADMIN") return true;
  return (await prisma.groupRoleAssignment.count({ where: { userId: session.userId, role: { in: ["TEAM_LEADER", "PMD"] }, group: { boardId } } })) > 0;
}

export async function listRiskTodos(riskId: string): Promise<RiskTodoRow[]> {
  const found = await accessibleRisk(riskId);
  if (!found) return [];
  const rows = await prisma.riskTodo.findMany({
    where: { riskId },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    include: { units: { orderBy: { unit: { order: "asc" } }, select: { unitCode: true } } },
  });
  const me = await prisma.user.findUnique({ where: { id: found.session.userId }, select: { discipline: true } });
  const canManage = await canManageTodos(found.session, found.risk.boardId);
  const entries = await prisma.todoNoteEntry.findMany({ where: { riskTodoId: { in: rows.map((t) => t.id) } } });
  const notes = await noteRowsByTodo(entries);
  return rows.map((t) => {
    const unitCodes = t.units.map((u) => u.unitCode);
    return {
      id: t.id,
      text: t.text,
      done: t.done,
      doneAt: t.doneAt?.toISOString() ?? null,
      doneByName: t.doneByName,
      dueDate: t.dueDate,
      assigneeId: t.assigneeId,
      notes: notes.get(t.id) ?? [],
      createdAt: t.createdAt.toISOString(),
      unitCodes,
      canComplete: canCompleteRiskTodo(t, found.session),
      canLogTime: isRiskTodoCollaborator(unitCodes, me?.discipline ?? null),
      canManage,
    };
  });
}

/** 協作單位的選項:組織單位清單。 */
export async function listRiskTodoUnits(): Promise<{ code: string; label: string }[]> {
  await requireSession();
  return (await loadOrgUnits()).map((u) => ({ code: u.code, label: u.label }));
}

/** 整組換掉一筆待辦事項的協作單位。 */
export async function setRiskTodoUnits(todoId: string, unitCodes: string[]): Promise<{ error?: string }> {
  await requireSession();
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  const wanted = [...new Set(unitCodes)];
  const units = await prisma.orgUnit.findMany({ where: { code: { in: wanted } }, orderBy: { order: "asc" }, select: { code: true, label: true } });
  if (units.length !== wanted.length) return { error: "找不到這個單位,請重新整理後再試一次" };

  const { session, risk } = found;
  await prisma.$transaction([
    prisma.riskTodoUnit.deleteMany({ where: { todoId } }),
    prisma.riskTodoUnit.createMany({ data: units.map((u) => ({ todoId, unitCode: u.code })) }),
    prisma.activityLogEntry.create({
      data: {
        riskId: risk.id,
        boardId: risk.boardId,
        ...attributeAudit(
          session,
          session.userId,
          units.length
            ? `「${risk.title}」待辦事項「${todo.text}」的協作單位改為 ${units.map((u) => u.label).join("、")}`
            : `「${risk.title}」清除待辦事項「${todo.text}」的協作單位`
        ),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

/** assigneeId:不給(undefined)就用預設——文字裡 @ 的人、那一筆的負責人;null = 不指定。 */
export async function addRiskTodo(
  riskId: string,
  text: string,
  dueDate: string | null = null,
  assigneeId?: string | null
): Promise<{ error?: string }> {
  const found = await accessibleRisk(riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  const trimmed = text.trim();
  if (!trimmed) return { error: "請輸入待辦事項的內容" };
  if (trimmed.length > 1000) return { error: "內容太長了(上限 1000 字)" };
  if (dueDate !== null && !isValidDueDate(dueDate)) return { error: "期限的日期格式不正確" };

  const { session, risk } = found;
  const assignee = assigneeId === undefined ? ((await suggestRiskAssignee(riskId, trimmed))?.userId ?? null) : assigneeId;
  const assigneeLabel = assignee ? await assigneeName(assignee) : null;
  if (assignee && !assigneeLabel) return { error: "找不到這位處理者" };

  const count = await prisma.riskTodo.count({ where: { riskId } });
  await prisma.$transaction([
    prisma.riskTodo.create({ data: { riskId, text: trimmed, order: count, dueDate, createdById: session.userId, assigneeId: assignee } }),
    prisma.activityLogEntry.create({
      data: {
        riskId,
        boardId: risk.boardId,
        ...attributeAudit(session, session.userId, `「${risk.title}」新增待辦事項:「${trimmed}」${dueDate ? `(期限 ${dueDate})` : ""}${assigneeLabel ? `(處理者 ${assigneeLabel})` : ""}`),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

/** 設定(或清除,null)期限。改了期限就歸零提醒的階段,重新照新的期限提醒。 */
export async function setRiskTodoDueDate(todoId: string, dueDate: string | null): Promise<{ error?: string }> {
  await requireSession(); // 先確認登入,沒登入的人連待辦事項存不存在都不該知道
  if (dueDate !== null && !isValidDueDate(dueDate)) return { error: "期限的日期格式不正確" };
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  if (todo.dueDate === dueDate) return {};

  const { session, risk } = found;
  await prisma.$transaction([
    prisma.riskTodo.update({ where: { id: todoId }, data: { dueDate, remindedStage: 0 } }),
    prisma.activityLogEntry.create({
      data: {
        riskId: risk.id,
        boardId: risk.boardId,
        ...attributeAudit(
          session,
          session.userId,
          dueDate ? `「${risk.title}」設定待辦事項期限:「${todo.text}」→ ${dueDate}` : `「${risk.title}」清除待辦事項期限:「${todo.text}」(原本 ${todo.dueDate})`
        ),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

/** 改(或清掉,null)處理者。 */
export async function setRiskTodoAssignee(todoId: string, assigneeId: string | null): Promise<{ error?: string }> {
  await requireSession();
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  if (todo.assigneeId === assigneeId) return {};
  if (!(await canManageTodos(found.session, found.risk.boardId))) return { error: "只有 PMD 或 Project Leader 可以改處理者(管理者也可以)" };
  const label = assigneeId ? await assigneeName(assigneeId) : null;
  if (assigneeId && !label) return { error: "找不到這位處理者" };

  const { session, risk } = found;
  await prisma.$transaction([
    prisma.riskTodo.update({ where: { id: todoId }, data: { assigneeId } }),
    prisma.activityLogEntry.create({
      data: {
        riskId: risk.id,
        boardId: risk.boardId,
        ...attributeAudit(session, session.userId, assigneeId ? `「${risk.title}」待辦事項「${todo.text}」的處理者改為 ${label}` : `「${risk.title}」清除待辦事項「${todo.text}」的處理者`),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

/** 拖曳排序:orderedIds 是畫面上拖完的順序。這一筆底下的待辦事項順序一次重寫成 0、1、2…。 */
export async function reorderRiskTodos(riskId: string, orderedIds: string[]): Promise<{ error?: string }> {
  const found = await accessibleRisk(riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  const current = await prisma.riskTodo.findMany({ where: { riskId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const finalIds = mergeOrder(current.map((t) => t.id), orderedIds);
  await prisma.$transaction(finalIds.map((id, index) => prisma.riskTodo.update({ where: { id }, data: { order: index } })));
  revalidatePath(`/boards/${found.risk.boardId}`);
  return {};
}

/** 改待辦事項的名稱(文字)。名稱不能留空;要清掉請刪除這一筆。 */
export async function renameRiskTodo(todoId: string, rawText: string): Promise<{ error?: string }> {
  await requireSession();
  const normalized = normalizeTodoText(rawText);
  if ("error" in normalized) return normalized;
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  if (todo.text === normalized.text) return {};

  const { session, risk } = found;
  await prisma.$transaction([
    prisma.riskTodo.update({ where: { id: todoId }, data: { text: normalized.text } }),
    prisma.activityLogEntry.create({
      data: {
        riskId: risk.id,
        boardId: risk.boardId,
        ...attributeAudit(session, session.userId, `「${risk.title}」待辦事項改名:「${todo.text}」→「${normalized.text}」`),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

export async function toggleRiskTodo(todoId: string, done: boolean): Promise<{ error?: string }> {
  await requireSession(); // 先確認登入,沒登入的人連待辦事項存不存在都不該知道
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };

  const { session, risk } = found;
  if (!canCompleteRiskTodo(todo, session)) {
    const owner = todo.assigneeId ? await assigneeName(todo.assigneeId) : null;
    return { error: `這個待辦事項只有負責人${owner ? `(${owner})` : ""}可以勾完成,管理者可以代勾` };
  }
  await prisma.$transaction([
    prisma.riskTodo.update({ where: { id: todoId }, data: doneData(done, todo.done, session) }),
    prisma.activityLogEntry.create({
      data: {
        riskId: risk.id,
        boardId: risk.boardId,
        ...attributeAudit(session, session.userId, `「${risk.title}」${done ? "完成" : "取消完成"}待辦事項:「${todo.text}」`),
        category: "RISK",
      },
    }),
  ]);
  revalidatePath(`/boards/${risk.boardId}`);
  return {};
}

export async function deleteRiskTodo(todoId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  await requireSession(); // 先確認登入,沒登入的人連待辦事項存不存在都不該知道
  const todo = await prisma.riskTodo.findUnique({ where: { id: todoId } });
  if (!todo) return { error: "待辦事項不存在" };
  const found = await accessibleRisk(todo.riskId);
  if (!found) return { error: "找不到這筆紀錄" };
  if (!(await canManageTodos(found.session, found.risk.boardId))) return { error: "只有 PMD 或 Project Leader 可以刪除待辦事項(管理者也可以)" };
  await prisma.riskTodo.delete({ where: { id: todoId } });
  revalidatePath(`/boards/${found.risk.boardId}`);
  return {};
}
