"use server";

import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { wouldCreateCycle } from "@/shared/lib/orgChart";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { requireSession } from "@/shared/lib/session";
import { Prisma, type UserRole } from "@prisma/client";
import { UserError } from "@/shared/lib/userError";
import { ISSUE_ROLE_LABELS, type IssueRole } from "@/shared/lib/userSystemRoles";
import { ISSUE_LANES, ISSUE_LANE_LABELS, type IssueLane } from "@/shared/lib/userSystemRoles";
import { MATERIALS_ROLES, MATERIALS_ROLE_LABELS, type MaterialsRole } from "@/shared/lib/userSystemRoles";

const ISSUE_ROLES: IssueRole[] = ["REPORTER", "HANDLER", "MANAGER"];

export async function listUsers() {
  await requireSession();
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      chineseName: true,
      email: true,
      role: true,
      avatarUrl: true,
      createdAt: true,
      supervisorId: true,
      supervisor: { select: { id: true, name: true } },
      orgNodeId: true,
      lockedUntil: true,
      suspendedAt: true,
      hourlyRate: true,
      discipline: true,
      monthlySalary: true,
      canViewAllTimesheets: true,
      canApproveBudget: true,
      timesheetNoApproval: true,
      pmAccess: true,
      expenseAccess: true,
      materialsRole: true,
      issueRole: true,
      issueLanes: true,
    },
    orderBy: { order: "asc" },
  });
  // Decimal is a class instance; a client component can only be handed plain
  // values, so the rates cross that boundary as numbers.
  return users.map((user) => ({
    ...user,
    hourlyRate: user.hourlyRate ? Number(user.hourlyRate) : null,
    monthlySalary: user.monthlySalary ? Number(user.monthlySalary) : null,
  }));
}

/**
 * 所屬單位。人力成本與人力規劃都照這個歸戶,所以它跟費率一樣是自己一支,
 * 不必為了改它把整個編輯表單打開。
 */
export async function updateUserDiscipline(userId: string, discipline: string | null) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定所屬單位");
  }
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, discipline: true },
  });
  await prisma.user.update({ where: { id: userId }, data: { discipline } });
  await logAudit(
    "COST",
    session.userId,
    `${target?.name ?? userId} 的所屬單位:${target?.discipline ?? "(未設定)"} → ${discipline ?? "(未設定)"}`
  );
  revalidatePath("/users");
}

/**
 * 指定某個人可以檢視全部成員的工時統計。沒勾的主管只看得到直屬部屬,
 * 見 timesheet.ts 的 canViewTimesheetOf。
 */
export async function updateUserTimesheetAccess(userId: string, canViewAll: boolean) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定工時檢視權限");
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  if (!target) throw new UserError("找不到使用者");

  await prisma.user.update({ where: { id: userId }, data: { canViewAllTimesheets: canViewAll } });
  await logAudit(
    "SETTINGS",
    session.userId,
    `${target.name} ${canViewAll ? "可以檢視全部成員的工時" : "不再能檢視全部成員的工時"}`
  );
  revalidatePath("/users");
}

/**
 * 指定預算核準人(總經理):人力、材料這類 DM 估出來的預算要他核準才會變成核准預算;
 * 有這個身分的人看得到所有看板的預算。可以指定不只一位。
 */
export async function updateUserBudgetApprover(userId: string, canApprove: boolean) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以指定預算核準人");
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  if (!target) throw new UserError("找不到使用者");

  await prisma.user.update({ where: { id: userId }, data: { canApproveBudget: canApprove } });
  await logAudit("SETTINGS", session.userId, `${target.name} ${canApprove ? "成為預算核準人(總經理)" : "不再是預算核準人"}`);
  revalidatePath("/users");
}

/**
 * 設定某個人的工時免審核:之後登記的專案工時與對應專案的會議工時直接生效;目前還在待審的
 * 一併視為核准(註記「免審核」),不留下一堆沒人處理的待審。
 */
export async function updateUserTimesheetNoApproval(userId: string, noApproval: boolean) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定工時免審核");
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  if (!target) throw new UserError("找不到使用者");

  await prisma.user.update({ where: { id: userId }, data: { timesheetNoApproval: noApproval } });
  let approved = 0;
  if (noApproval) {
    const now = new Date();
    const [a, b] = await Promise.all([
      prisma.timeEntry.updateMany({
        where: { userId, status: "PENDING" },
        data: { status: "APPROVED", decidedAt: now, decisionNote: "免審核" },
      }),
      prisma.activityTimeEntry.updateMany({
        where: { userId, status: "PENDING" },
        data: { status: "APPROVED", decidedAt: now, decisionNote: "免審核" },
      }),
    ]);
    approved = a.count + b.count;
  }
  await logAudit(
    "SETTINGS",
    session.userId,
    `${target.name} 的工時${noApproval ? `設為免審核(待審的 ${approved} 筆一併視為核准)` : "恢復為需要審核"}`
  );
  revalidatePath("/users");
  revalidatePath("/approvals");
  revalidatePath("/timesheet");
}

/**
 * 設定某個人能進哪個系統:專案管理系統(pmAccess)、ISSUE TRACKER(issueRole:null = 不能進)、費用申請系統(expenseAccess,不給 = 不變)
 * 與物料採購系統(materialsRole:null = 不能進,不給 = 不變)。
 * 管理者(ADMIN)四個系統一律可進,這裡的設定對他沒有作用。
 */
export async function updateUserSystemAccess(userId: string, pmAccess: boolean, issueRole: IssueRole | null, issueLanes?: IssueLane[], expenseAccess?: boolean, materialsRole?: MaterialsRole | null) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定系統使用權限");
  }
  if (issueRole !== null && !ISSUE_ROLES.includes(issueRole)) throw new UserError("ISSUE TRACKER 角色不正確");
  if (materialsRole && !MATERIALS_ROLES.includes(materialsRole)) throw new UserError("物料採購系統角色不正確");
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, role: true } });
  if (!target) throw new UserError("找不到使用者");

  const lanes = issueLanes === undefined ? undefined : [...new Set(issueLanes)];
  if (lanes && lanes.some((l) => !ISSUE_LANES.includes(l))) throw new UserError("流程角色不正確");
  await prisma.user.update({ where: { id: userId }, data: { pmAccess, issueRole, ...(expenseAccess === undefined ? {} : { expenseAccess }), ...(materialsRole === undefined ? {} : { materialsRole }), ...(lanes ? { issueLanes: lanes } : {}) } });
  await logAudit(
    "ACCESS",
    session.userId,
    `${target.name} 的系統權限:專案管理系統${pmAccess ? "可進" : "不可進"}${expenseAccess === undefined ? "" : `、費用申請系統${expenseAccess ? "可進" : "不可進"}`}${materialsRole === undefined ? "" : `、物料採購系統${materialsRole ? MATERIALS_ROLE_LABELS[materialsRole] : "不可進"}`}、ISSUE TRACKER ${issueRole ? ISSUE_ROLE_LABELS[issueRole] : "不可進"}${lanes ? `、流程角色 ${lanes.length ? lanes.map((l) => ISSUE_LANE_LABELS[l]).join("/") : "無"}` : ""}`
  );
  revalidatePath("/users");
}

/**
 * 一旦組織圖可以超過兩階,「指自己」就不再是唯一會繞回來的指派 ——
 * A→B→A 也是,而且成環的那一群人會從每個人的下轄範圍裡消失。
 */
async function cycleError(userId: string, supervisorId: string | null): Promise<string | null> {
  if (!supervisorId) return null;
  const users = await prisma.user.findMany({ select: { id: true, supervisorId: true } });
  if (!wouldCreateCycle(users, userId, supervisorId)) return null;
  const who = await prisma.user.findUnique({ where: { id: supervisorId }, select: { name: true } });
  return userId === supervisorId
    ? "不可指定自己為主管"
    : `不可指定「${who?.name ?? supervisorId}」為主管:他在這個人的下轄範圍裡,會繞成一圈`;
}

async function requireNoCycle(userId: string, supervisorId: string | null) {
  const error = await cycleError(userId, supervisorId);
  if (error) throw new UserError(error);
}

/** Email 已經有人註冊了。新增、修改使用者都用這句。 */
const EMAIL_TAKEN = "此 Email 已經有人註冊了,請改用別的 Email";

/**
 * 預期會發生的錯誤(Email 重複、欄位沒填……)用回傳值帶回去,不用丟例外:production 的 Next.js 會把
 * 丟出來的錯誤訊息洗成「Minified React error #441」,畫面上就看不到原因了。
 */
export async function createUser(
  name: string,
  email: string,
  password: string,
  role: UserRole,
  supervisorId: string | null,
  chineseName = ""
): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    return { error: "只有管理員可以新增使用者" };
  }

  const trimmedName = name.trim();
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedName || !trimmedEmail || !password) {
    return { error: "姓名、Email、密碼皆為必填" };
  }
  if (password.length < 8) {
    return { error: "密碼至少需要 8 個字元" };
  }

  const existing = await prisma.user.findUnique({ where: { email: trimmedEmail } });
  if (existing) {
    return { error: EMAIL_TAKEN };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const maxOrder = await prisma.user.aggregate({ _max: { order: true } });
  try {
    await prisma.user.create({
      data: {
        name: trimmedName,
        chineseName: chineseName.trim() || null,
        email: trimmedEmail,
        passwordHash,
        role,
        // 主管本來一律被寫成 null,所以組織圖鎖死在剛好兩階。現在誰都可以有
        // 自己的主管,階層要幾階由填法決定。
        supervisorId,
        order: (maxOrder._max.order ?? -1) + 1,
      },
    });
  } catch (err) {
    // 兩個人同時用同一個 Email 新增:上面的檢查都沒擋到,資料庫的唯一限制會擋。
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: EMAIL_TAKEN };
    throw err;
  }

  revalidatePath("/users");
  return {};
}

export async function updateUser(
  userId: string,
  name: string,
  email: string,
  role: UserRole,
  supervisorId: string | null,
  /** 不給 = 不變;空字串 = 清掉。 */
  chineseName?: string
): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    return { error: "只有管理員可以修改使用者" };
  }

  const trimmedName = name.trim();
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedName || !trimmedEmail) {
    return { error: "姓名、Email 皆為必填" };
  }
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) {
    return { error: "找不到使用者" };
  }
  // 掛在組織架構圖上的人,所屬主管由架構圖決定,這裡改不動。
  const orgManaged = !!target.orgNodeId;
  if (!orgManaged) {
    const cycle = await cycleError(userId, supervisorId);
    if (cycle) return { error: cycle };
  }

  const emailOwner = await prisma.user.findUnique({ where: { email: trimmedEmail } });
  if (emailOwner && emailOwner.id !== userId) {
    return { error: EMAIL_TAKEN };
  }

  if (target.role === "ADMIN" && role !== "ADMIN") {
    const adminCount = await prisma.user.count({ where: { role: "ADMIN" } });
    if (adminCount <= 1) {
      return { error: "至少需保留一位管理者" };
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          name: trimmedName,
          ...(chineseName === undefined ? {} : { chineseName: chineseName.trim() || null }),
          email: trimmedEmail,
          role,
          supervisorId: orgManaged ? target.supervisorId : supervisorId,
        },
      });
      // 不再帶人的話,他的部屬往上接一層,而不是全部變成「未設定」—— 兩階
      // 的時候上面沒有人可以接,所以只能清空;現在有了,清空等於把一整支
      // 從組織圖上砍掉。
      if (target.role === "SUPERVISOR" && role === "MEMBER") {
        await tx.user.updateMany({
          where: { supervisorId: userId },
          data: { supervisorId },
        });
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: EMAIL_TAKEN };
    throw err;
  }

  revalidatePath("/users");
  return {};
}

/**
 * 刪除使用者本身(檢查、刪除)。專案管理那邊的連動(人力表名額被清掉後要重算人力預算)
 * 由 userPm.ts 的 deleteUser 接在後面做,畫面請用那一支。
 */
export async function deleteUserRecord(userId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    return { error: "只有管理員可以刪除使用者" };
  }
  if (session.userId === userId) {
    return { error: "不可刪除自己的帳號" };
  }

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) {
    return { error: "找不到使用者" };
  }

  if (target.role === "ADMIN") {
    const adminCount = await prisma.user.count({ where: { role: "ADMIN" } });
    if (adminCount <= 1) {
      return { error: "至少需保留一位管理者" };
    }
  }

  const [boardCount, commentCount, attachmentCount] = await Promise.all([
    prisma.board.count({ where: { ownerId: userId } }),
    prisma.comment.count({ where: { authorId: userId } }),
    prisma.attachment.count({ where: { uploaderId: userId } }),
  ]);
  if (boardCount > 0) {
    return { error: `此使用者擁有 ${boardCount} 個看板,請先轉移看板擁有者或刪除該看板後再刪除使用者` };
  }
  if (commentCount > 0 || attachmentCount > 0) {
    return { error: "此使用者仍有留言或上傳檔案紀錄,無法刪除" };
  }

  await prisma.user.delete({ where: { id: userId } });

  revalidatePath("/users");
  return {};
}

export async function reorderUsers(orderedUserIds: string[]) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以調整使用者順序");
  }

  await prisma.$transaction(
    orderedUserIds.map((id, index) =>
      prisma.user.update({ where: { id }, data: { order: index } })
    )
  );

  revalidatePath("/users");
}

export async function updateUserSupervisor(
  userId: string,
  supervisorId: string | null
) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定所屬主管");
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { orgNodeId: true } });
  if (target?.orgNodeId) {
    throw new UserError("這個人掛在組織架構圖上,所屬主管由架構圖決定,請到「組織架構圖」修改");
  }
  await requireNoCycle(userId, supervisorId);

  await prisma.user.update({
    where: { id: userId },
    data: { supervisorId },
  });

  revalidatePath("/users");
}

export async function updateUserAvatar(userId: string, avatarUrl: string | null) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以設定使用者頭像");
  }
  if (avatarUrl && avatarUrl.length > 2_000_000) {
    throw new UserError("圖片檔案過大,請使用較小的圖片");
  }

  await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl },
  });

  revalidatePath("/users");
  revalidatePath("/boards");
  revalidatePath("/dashboard");
}

export async function adminResetUserPassword(userId: string, newPassword: string): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    return { error: "只有管理員可以重設使用者密碼" };
  }
  if (newPassword.length < 8) {
    return { error: "密碼至少需要 8 個字元" };
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
      resetToken: null,
      resetTokenExpiresAt: null,
    },
  });

  revalidatePath("/users");
  return {};
}

/** Self-service version of updateUserAvatar — any logged-in user may set
 *  their own photo, no ADMIN check. */
export async function updateOwnAvatar(avatarUrl: string | null) {
  const session = await requireSession();
  if (session.impersonatorId) throw new UserError("以別人的身分檢視時,不能更換對方的照片");
  if (avatarUrl && avatarUrl.length > 2_000_000) {
    throw new UserError("圖片檔案過大,請使用較小的圖片");
  }

  await prisma.user.update({
    where: { id: session.userId },
    data: { avatarUrl },
  });

  revalidatePath("/users");
  revalidatePath("/boards");
  revalidatePath("/dashboard");
}

/** Self-service password change — unlike adminResetUserPassword, requires
 *  the current password so a briefly-unattended session can't be used to
 *  silently lock the real owner out. */
export async function updateOwnPassword(currentPassword: string, newPassword: string) {
  const session = await requireSession();
  if (session.impersonatorId) throw new UserError("以別人的身分檢視時,不能變更對方的密碼");
  if (newPassword.length < 8) {
    throw new UserError("新密碼至少需要 8 個字元");
  }

  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) {
    throw new UserError("找不到使用者");
  }
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) {
    throw new UserError("目前密碼不正確");
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: session.userId },
    data: {
      passwordHash,
      resetToken: null,
      resetTokenExpiresAt: null,
    },
  });
}

/**
 * 停用 / 啟用帳號(離職、但工作還沒人接):停用後不能登入、現有的登入立刻失效、不收通知與信、不出現在新指派的人選裡;
 * 指派、紀錄與歷史都保留,隨時可以啟用。只有管理者;不能停用自己;代理人代理期間不能做(帳號管理要本人)。
 */
export async function setUserSuspended(userId: string, suspended: boolean): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") return { error: "只有管理員可以停用或啟用帳號" };
  if (session.delegation) return { error: "代理人不能停用或啟用帳號,請原本的管理者自己處理" };
  if (userId === session.userId) return { error: "不能停用自己的帳號" };
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, suspendedAt: true } });
  if (!target) return { error: "找不到這個使用者" };
  if (!!target.suspendedAt === suspended) return {};

  await prisma.user.update({
    where: { id: userId },
    // 停用時順便把沒用掉的重設密碼連結作廢;啟用時把登入失敗次數歸零。
    data: suspended
      ? { suspendedAt: new Date(), resetToken: null, resetTokenExpiresAt: null }
      : { suspendedAt: null, failedLoginAttempts: 0, lockedUntil: null },
  });
  await logAudit("ACCESS", session.userId, `${suspended ? "停用" : "啟用"}帳號「${target.name}」(${target.email})`);
  revalidatePath("/users");
  return {};
}

export async function unlockUser(userId: string) {
  const session = await requireSession();
  if (session.role !== "ADMIN") {
    throw new UserError("只有管理員可以解除帳號鎖定");
  }

  await prisma.user.update({
    where: { id: userId },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  revalidatePath("/users");
}
