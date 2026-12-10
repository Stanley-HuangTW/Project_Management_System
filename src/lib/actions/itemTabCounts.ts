"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireItemBoardAccess } from "@/shared/lib/boardAccess";

/**
 * 項目卡片各分頁標題上的數量:更新(留言)幾則、檔案幾個、連結幾個、待辦事項完成幾項 / 共幾項。
 * 數量跟分頁裡列出來的一樣算(檔案不含記帳憑證),只是不把內容撈回來。
 */
export type ItemTabCounts = { updates: number; files: number; links: number; todosDone: number; todosTotal: number };

export async function getItemTabCounts(itemId: string): Promise<ItemTabCounts> {
  const session = await requireSession();
  await requireItemBoardAccess(itemId, session);
  const [updates, files, links, todosTotal, todosDone] = await Promise.all([
    prisma.comment.count({ where: { itemId } }),
    prisma.attachment.count({ where: { itemId, expenseId: null, commitmentId: null } }),
    prisma.itemLink.count({ where: { itemId } }),
    prisma.todoItem.count({ where: { itemId } }),
    prisma.todoItem.count({ where: { itemId, done: true } }),
  ]);
  return { updates, files, links, todosDone, todosTotal };
}
