"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession, setSessionCookie } from "@/shared/lib/session";
import { logAudit } from "@/shared/lib/activityLog";
import { IMPERSONATION_SECONDS } from "@/shared/lib/impersonation";
import {
  addDelegateError,
  delegationStatus,
  periodLabel,
  startDelegationError,
  taipeiStamp,
  type DelegationPeriod,
  type DelegationStatus,
} from "@/shared/lib/delegation";
import { filterInAppRecipients } from "@/shared/lib/notify";

/**
 * 代理人設定(個人資料視窗用,三個系統共用)。
 * 錯誤用回傳值帶回去(正式環境丟出來的訊息會被洗成一句通用的話)。
 */

export type DelegationEntry = { userId: string; name: string; startAt: string | null; endAt: string | null; status: DelegationStatus };
export type DelegatedLog = { id: string; at: string; delegateName: string; message: string };
export type DelegationState = {
  /** 現在正在代操作(管理者切換視角或代理)中:不能設定代理人,也不能再切換。 */
  impersonating: boolean;
  /** 我指定的代理人。 */
  mine: DelegationEntry[];
  /** 指定我當代理人的人(有效的),可以切過去代理。 */
  asDelegate: DelegationEntry[];
  /** 可以指定的人(全部使用者,扣掉自己與已經指定的)。 */
  candidates: { id: string; name: string }[];
  /** 代理人替我做的事(最近 20 筆)。 */
  recent: DelegatedLog[];
};

const EMPTY: DelegationState = { impersonating: false, mine: [], asDelegate: [], candidates: [], recent: [] };

export async function getDelegationState(): Promise<DelegationState> {
  const session = await requireSession();
  if (session.impersonatorId) return { ...EMPTY, impersonating: true };
  const now = taipeiStamp();
  const [mine, asDelegateRows, users, logs] = await Promise.all([
    prisma.userDelegate.findMany({ where: { principalId: session.userId }, include: { delegate: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.userDelegate.findMany({ where: { delegateId: session.userId }, include: { principal: { select: { id: true, name: true, suspendedAt: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ select: { id: true, name: true, suspendedAt: true }, orderBy: { name: "asc" } }),
    prisma.activityLogEntry.findMany({
      where: { onBehalfOfId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, createdAt: true, message: true, actorId: true },
    }),
  ]);
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const taken = new Set(mine.map((m) => m.delegateId));
  return {
    impersonating: false,
    mine: mine.map((m) => ({ userId: m.delegate.id, name: m.delegate.name, startAt: m.startAt, endAt: m.endAt, status: delegationStatus(m, now) })),
    // 已經結束的不列;還沒開始的列出來(按鈕不能按),才知道什麼時候輪到自己。
    asDelegate: asDelegateRows
      .map((r) => ({ userId: r.principal.id, name: r.principal.name, startAt: r.startAt, endAt: r.endAt, status: delegationStatus(r, now), suspended: !!r.principal.suspendedAt }))
      .filter((r) => !r.suspended && r.status !== "expired"),
    candidates: users.filter((u) => u.id !== session.userId && !taken.has(u.id) && !u.suspendedAt).map((u) => ({ id: u.id, name: u.name })),
    recent: logs.map((l) => ({ id: l.id, at: l.createdAt.toISOString(), delegateName: (l.actorId && nameOf.get(l.actorId)) || "", message: l.message })),
  };
}

async function notifyOne(userId: string, actorId: string, message: string) {
  try {
    const [ok] = await filterInAppRecipients(prisma, "APPROVAL", [userId]);
    if (ok) await prisma.notification.create({ data: { userId, actorId, type: "APPROVAL", message, link: "/select-system" } });
  } catch (err) {
    console.error("[delegation] 通知失敗", err);
  }
}

/** 指定(或更新起訖)代理人。起訖是台北時間 "YYYY-MM-DDTHH:mm",null = 那一端不限。 */
export async function addDelegate(delegateUserId: string, period: DelegationPeriod): Promise<{ error?: string }> {
  const { startAt, endAt } = period;
  const session = await requireSession();
  const target = await prisma.user.findUnique({ where: { id: delegateUserId }, select: { id: true, name: true } });
  const error = addDelegateError(session, delegateUserId, target !== null, { startAt, endAt }, taipeiStamp());
  if (error || !target) return { error: error ?? "找不到這個使用者" };
  await prisma.userDelegate.upsert({
    where: { principalId_delegateId: { principalId: session.userId, delegateId: target.id } },
    create: { principalId: session.userId, delegateId: target.id, startAt, endAt },
    update: { startAt, endAt },
  });
  await logAudit("ACCESS", session.userId, `指定「${target.name}」為代理人(${periodLabel({ startAt, endAt })})`);
  await notifyOne(target.id, session.userId, `${session.name} 指定你為他的代理人(${periodLabel({ startAt, endAt })});在個人資料可以切換成代理他的身分`);
  return {};
}

export async function removeDelegate(delegateUserId: string): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.impersonatorId) return { error: "代操作 / 代理期間不能設定代理人,請先退出" };
  const row = await prisma.userDelegate.findUnique({
    where: { principalId_delegateId: { principalId: session.userId, delegateId: delegateUserId } },
    include: { delegate: { select: { name: true } } },
  });
  if (!row) return {};
  await prisma.userDelegate.delete({ where: { id: row.id } });
  await logAudit("ACCESS", session.userId, `取消「${row.delegate.name}」的代理人資格`);
  return {};
}

/** 代理人切換成被代理的人的身分(4 小時,或對方取消 / 代理到期就失效)。 */
export async function startDelegation(principalId: string): Promise<{ error?: string }> {
  const session = await requireSession();
  const [setting, principal] = await Promise.all([
    prisma.userDelegate.findUnique({ where: { principalId_delegateId: { principalId, delegateId: session.userId } }, select: { startAt: true, endAt: true } }),
    prisma.user.findUnique({ where: { id: principalId }, select: { id: true, email: true, name: true, role: true, suspendedAt: true } }),
  ]);
  const error = startDelegationError(session, principalId, setting, taipeiStamp());
  if (error || !principal) return { error: error ?? "找不到這個使用者" };
  if (principal.suspendedAt) return { error: "對方的帳號已停用,不能代理" };

  // 先記再換:這一筆還是用代理人自己的登入狀態寫的;對方也收到通知,知道有人開始代理他。
  await logAudit("ACCESS", session.userId, `開始以代理人的身分代「${principal.name}」(${principal.email})操作`);
  await notifyOne(principal.id, session.userId, `你的代理人 ${session.name} 開始代你處理工作(紀錄會註記代理人代為操作)`);
  await setSessionCookie(
    {
      userId: principal.id,
      email: principal.email,
      name: principal.name,
      role: principal.role,
      impersonatorId: session.userId,
      impersonatorName: session.name,
      delegation: true,
    },
    IMPERSONATION_SECONDS
  );
  return {};
}
