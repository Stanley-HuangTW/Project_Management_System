"use server";

import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess, requireItemBoardAccess } from "@/shared/lib/boardAccess";
import { logActivity } from "@/shared/lib/activityLog";
import { attributeAudit } from "@/shared/lib/impersonation";
import { noteForLog, normalizeNoteEntry, parseNoteRefs, wantedNoteRefs } from "@/lib/todoNote";
import { findMentionedUserIds, type BodyRef } from "@/lib/mentions";
import { canAccessBoard } from "@/shared/lib/boardAccess";
import { filterInAppRecipients, notifyEmailIfNeeded } from "@/shared/lib/notify";
import { itemLink, riskLink } from "@/shared/lib/notificationLink";
import { visibleItemIdsForBoard } from "@/lib/serverVisibility";
import { Prisma } from "@prisma/client";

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

/** 引用只收:屬於這個看板、這個人看得到的工作項,或同一個看板的風險 / 議題,而且內文裡還寫著「#名字」。 */
async function validNoteRefs(found: Resolved, text: string, rawRefs: unknown): Promise<BodyRef[]> {
  const wanted = wantedNoteRefs(text, rawRefs);
  if (wanted.length === 0) return [];
  const [items, risks, visible] = await Promise.all([
    prisma.item.findMany({ where: { id: { in: wanted.filter((r) => r.kind === "item").map((r) => r.id) }, boardId: found.boardId, deletedAt: null }, select: { id: true } }),
    prisma.riskEntry.findMany({ where: { id: { in: wanted.filter((r) => r.kind === "risk").map((r) => r.id) }, boardId: found.boardId }, select: { id: true } }),
    visibleItemIdsForBoard(found.boardId, found.session),
  ]);
  const itemIds = new Set(items.map((i) => i.id).filter((id) => visible.has(id)));
  const riskIds = new Set(risks.map((r) => r.id));
  return wanted.filter((r) => (r.kind === "item" ? itemIds.has(r.id) : riskIds.has(r.id)));
}

const refsJson = (refs: BodyRef[]) => (refs.length > 0 ? (refs as unknown as Prisma.InputJsonValue) : undefined);

/**
 * 備註裡 @ 到的人收到通知(跟留言一樣:類型「被留言」,站內 / 信件依各人的通知設定)。
 * 只通知進得了這個看板的人;自己 @ 自己不通知;改備註時只通知這次新加的(原本就 @ 過的不重複通知)。
 */
async function notifyNoteMentions(found: Resolved, text: string, previousText: string | null) {
  try {
    const users = await prisma.user.findMany({ select: { id: true, name: true, email: true, role: true } });
    const before = new Set(previousText ? findMentionedUserIds(previousText, users) : []);
    const mentioned = findMentionedUserIds(text, users).filter((id) => id !== found.session.userId && !before.has(id));
    const reachable: string[] = [];
    for (const id of mentioned) {
      const u = users.find((x) => x.id === id);
      if (u && (await canAccessBoard({ ...found.session, userId: u.id, email: u.email, name: u.name, role: u.role }, found.boardId))) reachable.push(id);
    }
    if (reachable.length === 0) return;
    const message = `${found.session.name} 在待辦事項「${found.todoText}」的備註中提到你`;
    const link = found.kind === "item" ? itemLink(found.boardId, found.itemId, "checklist") : `${riskLink(found.boardId, found.riskId)}&riskTab=todos`;
    const inApp = new Set(await filterInAppRecipients(prisma, "COMMENTED", reachable));
    for (const userId of reachable) {
      if (inApp.has(userId)) {
        await prisma.notification.create({
          data: { userId, actorId: found.session.userId, type: "COMMENTED", message, ...(found.kind === "item" ? { itemId: found.itemId } : { riskId: found.riskId }) },
        });
      }
      await notifyEmailIfNeeded(userId, "COMMENTED", message, link);
    }
  } catch (err) {
    // 通知失敗不能讓備註存不進去。
    console.error("[todoNote] 通知被 @ 的人失敗", err);
  }
}

export async function addTodoNote(target: Target, rawText: string, rawRefs?: BodyRef[]): Promise<{ error?: string }> {
  const normalized = normalizeNoteEntry(rawText);
  if ("error" in normalized) return normalized;
  const found = await resolveTodo(target);
  if (!found) return { error: "待辦事項不存在" };
  const refs = await validNoteRefs(found, normalized.text, rawRefs);
  await prisma.todoNoteEntry.create({
    data: {
      text: normalized.text,
      refs: refsJson(refs),
      authorId: found.session.userId,
      ...(target.kind === "item" ? { todoItemId: target.todoId } : { riskTodoId: target.todoId }),
    },
  });
  await writeLog(found, "新增", normalized.text);
  await notifyNoteMentions(found, normalized.text, null);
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
export async function updateTodoNote(noteId: string, rawText: string, rawRefs?: BodyRef[]): Promise<{ error?: string }> {
  const normalized = normalizeNoteEntry(rawText);
  if ("error" in normalized) return normalized;
  await requireSession();
  const existing = await targetOfEntry(noteId);
  if (!existing) return { error: "備註不存在" };
  const found = await resolveTodo(existing.target);
  if (!found) return { error: "待辦事項不存在" };
  const refs = await validNoteRefs(found, normalized.text, rawRefs);
  const before = await prisma.todoNoteEntry.findUnique({ where: { id: noteId }, select: { refs: true } });
  if (existing.text === normalized.text && JSON.stringify(parseNoteRefs(before?.refs)) === JSON.stringify(refs)) return {};
  await prisma.todoNoteEntry.update({ where: { id: noteId }, data: { text: normalized.text, refs: refsJson(refs) ?? Prisma.DbNull } });
  await writeLog(found, "修改", normalized.text);
  await notifyNoteMentions(found, normalized.text, existing.text);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}

export async function deleteTodoNote(noteId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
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
