"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess, requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { logActivity } from "@/shared/lib/activityLog";
import { attributeAudit } from "@/shared/lib/impersonation";
import { noteForLog, normalizeNoteEntry } from "@/lib/todoNote";

/**
 * 待辦事項的備註:一個待辦事項可以有很多筆,每筆自己記更新時間(改內容時更新)。
 * 工作項的待辦事項與風險 / 議題的待辦事項共用。看得到那個看板的人都能新增、改、刪(跟待辦事項本身一樣不設限),
 * 每一次都記在稽核紀錄 / 風險的「紀錄」分頁。
 */

type Target = { kind: "item"; itemId: string; todoId: string } | { kind: "risk"; todoId: string };

/** 這筆待辦事項屬於哪裡、我進不進得去;回傳寫紀錄要用的資訊,找不到回 null。 */
async function resolveTodo(target: Target) {
  const session = await requireSession();
  if (target.kind === "item") {
    const todo = await prisma.todoItem.findUnique({ where: { id: target.todoId } });
    if (!todo || todo.itemId !== target.itemId) return null;
    const boardId = await requireItemBoardAccess(todo.itemId, session);
    return { session, kind: "item" as const, boardId, todoText: todo.text, itemId: todo.itemId };
  }
  const todo = await prisma.riskTodo.findUnique({ where: { id: target.todoId } });
  if (!todo) return null;
  const risk = await prisma.riskEntry.findUnique({ where: { id: todo.riskId }, select: { id: true, boardId: true, title: true } });
  if (!risk) return null;
  await requireBoardAccess(risk.boardId, session);
  return { session, kind: "risk" as const, boardId: risk.boardId, todoText: todo.text, riskId: risk.id, riskTitle: risk.title };
}

type Resolved = NonNullable<Awaited<ReturnType<typeof resolveTodo>>>;

async function writeLog(r: Resolved, verb: string, text: string) {
  if (r.kind === "item") {
    await logActivity(r.itemId, r.session.userId, `${verb}待辦事項「${r.todoText}」的備註:${noteForLog(text)}`);
  } else {
    await prisma.activityLogEntry.create({
      data: {
        riskId: r.riskId,
        boardId: r.boardId,
        ...attributeAudit(r.session, r.session.userId, `「${r.riskTitle}」${verb}待辦事項「${r.todoText}」的備註:${noteForLog(text)}`),
        category: "RISK",
      },
    });
  }
}

export async function addTodoNote(target: Target, rawText: string): Promise<{ error?: string }> {
  const normalized = normalizeNoteEntry(rawText);
  if ("error" in normalized) return normalized;
  const found = await resolveTodo(target);
  if (!found) return { error: "待辦事項不存在" };
  await prisma.todoNoteEntry.create({
    data: {
      text: normalized.text,
      authorId: found.session.userId,
      ...(target.kind === "item" ? { todoItemId: target.todoId } : { riskTodoId: target.todoId }),
    },
  });
  await writeLog(found, "新增", normalized.text);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}

/** 備註屬於哪個待辦事項,轉成 resolveTodo 認得的 target。 */
async function targetOfEntry(noteId: string): Promise<{ target: Target; text: string } | null> {
  const entry = await prisma.todoNoteEntry.findUnique({
    where: { id: noteId },
    include: { todoItem: { select: { id: true, itemId: true } }, riskTodo: { select: { id: true } } },
  });
  if (!entry) return null;
  if (entry.todoItem) return { target: { kind: "item", itemId: entry.todoItem.itemId, todoId: entry.todoItem.id }, text: entry.text };
  if (entry.riskTodo) return { target: { kind: "risk", todoId: entry.riskTodo.id }, text: entry.text };
  return null;
}

/** 改一筆備註的內容:這一筆的更新時間跟著更新,別筆不動。 */
export async function updateTodoNote(noteId: string, rawText: string): Promise<{ error?: string }> {
  const normalized = normalizeNoteEntry(rawText);
  if ("error" in normalized) return normalized;
  await requireSession();
  const existing = await targetOfEntry(noteId);
  if (!existing) return { error: "備註不存在" };
  const found = await resolveTodo(existing.target);
  if (!found) return { error: "待辦事項不存在" };
  if (existing.text === normalized.text) return {};
  await prisma.todoNoteEntry.update({ where: { id: noteId }, data: { text: normalized.text } });
  await writeLog(found, "修改", normalized.text);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}

export async function deleteTodoNote(noteId: string): Promise<{ error?: string }> {
  await requireSession();
  const existing = await targetOfEntry(noteId);
  if (!existing) return { error: "備註不存在" };
  const found = await resolveTodo(existing.target);
  if (!found) return { error: "待辦事項不存在" };
  await prisma.todoNoteEntry.delete({ where: { id: noteId } });
  await writeLog(found, "刪除", existing.text);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}
