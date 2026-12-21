"use server";

import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { requireSession } from "@/shared/lib/session";
import { UserError } from "@/shared/lib/userError";
import { resyncBoardLabour } from "@/lib/actions/labourSheet";
import { deleteUserRecord } from "@/shared/actions/user";

/**
 * 使用者資料在專案管理裡的連動:月薪 / 費率決定人力成本,刪除使用者要重算人力預算。
 * 使用者管理頁本身(新增、改名、權限……)在共用的 user.ts,這裡只放碰到專案管理的部分。
 */

/** 這個人被指到的人力表名額所在的看板。他的月薪(或他這個人)一變,那些看板的人力預算要重算。 */
async function boardsWithSlotsOf(userId: string): Promise<string[]> {
  const slots = await prisma.labourSlot.findMany({ where: { userId }, select: { boardId: true }, distinct: ["boardId"] });
  return slots.map((s) => s.boardId);
}

/**
 * 月薪。時薪有填的時候仍然優先,所以填月薪不會動到現有的實際工時成本 ——
 * 換算順序見 labourPlan.ts 的 effectiveHourlyRate。
 *
 * 人力表裡指到這個人的名額,人力預算改用他的月薪算(沒設月薪的名額維持單位標準月薪),
 * 所以月薪一改,那些看板的人力預算(階段預算裡「人力」那一列)就跟著重算。
 */
export async function updateUserMonthlySalary(userId: string, salary: number | null) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定月薪");
  }
  if (salary !== null && (!Number.isFinite(salary) || salary < 0)) {
    throw new UserError("月薪必須是 0 或正數");
  }
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, monthlySalary: true },
  });
  await prisma.user.update({ where: { id: userId }, data: { monthlySalary: salary } });
  const boardIds = await boardsWithSlotsOf(userId);
  for (const boardId of boardIds) await resyncBoardLabour(boardId);
  await logAudit(
    "COST",
    session.userId,
    `${target?.name ?? userId} 的月薪:${target?.monthlySalary ? Number(target.monthlySalary) : "(未設定)"} → ${salary ?? "(未設定)"}${boardIds.length > 0 ? `,連動重算 ${boardIds.length} 塊看板的人力預算` : ""}`
  );
  revalidatePath("/users");
  revalidatePath("/dashboard");
}

/**
 * 每小時人力成本。Kept as its own action rather than another parameter on
 * updateUser: a rate changes on its own schedule (a promotion, a new year's
 * rates) and should not need the whole edit form opened to change it.
 */
export async function updateUserHourlyRate(userId: string, rate: number | null) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定費率");
  }
  if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
    throw new UserError("費率必須是 0 或正數");
  }
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, hourlyRate: true },
  });
  await prisma.user.update({ where: { id: userId }, data: { hourlyRate: rate } });
  // 費率直接決定 EVM 的人力成本,改動必須留得住。
  await logAudit(
    "COST",
    session.userId,
    `${target?.name ?? userId} 的費率:${target?.hourlyRate ? Number(target.hourlyRate) : "(未設定)"} → ${rate ?? "(未設定)"}`
  );
  revalidatePath("/users");
}

/**
 * 刪除使用者。被指到的人力表名額會變成沒指定人(外鍵 SetNull),它的人力預算就改回單位標準月薪,
 * 所以刪完要把那些看板的人力預算重算——要在刪除之前先記下是哪些看板。
 */
export async function deleteUser(userId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const slotBoardIds = await boardsWithSlotsOf(userId);
  const result = await deleteUserRecord(userId);
  if (result.error) return result;
  for (const boardId of slotBoardIds) await resyncBoardLabour(boardId);
  return result;
}
