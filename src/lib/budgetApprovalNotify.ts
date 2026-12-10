import { prisma } from "@/shared/lib/prisma";
import { notifyApproval } from "@/shared/lib/notify";
import { canAccessBoard } from "@/shared/lib/boardAccess";
import { APPROVAL_LABEL, type ApprovalCategory } from "@/lib/budgetApproval";

/**
 * 人力、材料的估算變動、跟核准預算不一樣時,通知預算核準人「有預算等你核準」,點下去開那塊看板的預算頁。
 *
 * 只通知進得了那塊看板的核準人(核準人沒被加進成員的私有看板,他打不開,通知了也沒用)。
 * 同一個人還沒讀的同一則通知不重複發,DM 連續改人力表不會洗版。不在 "use server" 檔案裡;通知失敗不影響人力表、BOM 的存檔。
 */
export async function notifyBudgetApprovalNeeded(boardId: string, category: ApprovalCategory, phaseName?: string) {
  try {
    const [board, approvers] = await Promise.all([
      prisma.board.findUnique({ where: { id: boardId }, select: { name: true } }),
      prisma.user.findMany({ where: { canApproveBudget: true }, select: { id: true, email: true, name: true, role: true } }),
    ]);
    if (!board || approvers.length === 0) return;
    const userIds: string[] = [];
    for (const u of approvers) {
      if (await canAccessBoard({ userId: u.id, email: u.email, name: u.name, role: u.role }, boardId)) userIds.push(u.id);
    }
    if (userIds.length === 0) return;
    await notifyApproval({
      userIds,
      actorId: null,
      link: `/boards/${boardId}?view=budget`,
      message: `「${board.name}」${phaseName ? `${phaseName}階段` : ""}的${APPROVAL_LABEL[category]}預算有新的估算,等你核準`,
      dedupeUnread: true,
    });
  } catch {
    // 通知不能讓人力表 / BOM 存不進去。
  }
}
