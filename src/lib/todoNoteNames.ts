import { prisma } from "@/shared/lib/prisma";
import { toNoteRows, type TodoNoteRow } from "@/lib/todoNote";

/** 一批待辦事項的備註 → 畫面用的列(查出寫備註的人的名字)。每個待辦事項一個陣列,key 是待辦事項的 id。 */
export async function noteRowsByTodo(
  entries: { id: string; text: string; authorId: string | null; legacy: boolean; refs?: unknown; createdAt: Date; updatedAt: Date; todoItemId: string | null; riskTodoId: string | null }[]
): Promise<Map<string, TodoNoteRow[]>> {
  const authorIds = [...new Set(entries.map((e) => e.authorId).filter((id): id is string => !!id))];
  const users = authorIds.length ? await prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const byTodo = new Map<string, typeof entries>();
  for (const e of entries) {
    const key = e.todoItemId ?? e.riskTodoId;
    if (!key) continue;
    byTodo.set(key, [...(byTodo.get(key) ?? []), e]);
  }
  return new Map([...byTodo].map(([key, list]) => [key, toNoteRows(list, nameOf)]));
}
