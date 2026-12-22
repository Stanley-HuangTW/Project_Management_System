import { prisma } from "@/shared/lib/prisma";
import type { SessionPayload } from "@/shared/lib/jwt";

/**
 * 停用帳號的簽核代簽:指名要某人簽的(閘門簽核、出口條件確認、風險 / 議題結案審核),那個人停用了就永遠等不到,
 * 由管理者代簽。只限管理者、只限「原簽核人已停用」的那一筆;紀錄註記是誰代簽、原簽核人是誰。
 */
export type ProxySign = { userId: string; name: string; note: string };

/** forUserId 沒給或就是自己 → null(照一般簽核);給了就檢查能不能代簽,不能回 error。 */
export async function resolveProxySign(session: Pick<SessionPayload, "userId" | "name" | "role">, forUserId: string | undefined): Promise<{ proxy: ProxySign | null } | { error: string }> {
  if (!forUserId || forUserId === session.userId) return { proxy: null };
  if (session.role !== "ADMIN") return { error: "只有管理者可以代停用帳號的人簽核" };
  const target = await prisma.user.findUnique({ where: { id: forUserId }, select: { name: true, suspendedAt: true } });
  if (!target) return { error: "找不到原簽核人" };
  if (!target.suspendedAt) return { error: `${target.name} 的帳號沒有停用,請由他本人簽核` };
  return { proxy: { userId: forUserId, name: target.name, note: `〔管理者「${session.name}」代簽:原簽核人 ${target.name} 帳號已停用〕` } };
}

/** 代簽的備註:原因 / 備註後面接代簽註記。 */
export function withProxyNote(comment: string, proxy: ProxySign | null): string {
  if (!proxy) return comment;
  return comment ? `${comment} ${proxy.note}` : proxy.note;
}
