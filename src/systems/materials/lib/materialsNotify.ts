import { prisma } from "@/shared/lib/prisma";
import { filterInAppRecipients, notifyEmailIfNeeded } from "@/shared/lib/notify";

/**
 * 物料採購系統的通知(類型 MATERIAL_FLOW):站內通知照「管理者有沒有關掉這個類型、每個人有沒有自己關掉」的閘門發,
 * email 走既有的寄信閘門(系統設定的 email 總開關、管理者關掉的類型、個人偏好)。操作的人自己不收;停用帳號不收。
 * 通知失敗不影響備料操作本身,呼叫端不用 try/catch。不在 "use server" 檔案裡。
 */
export async function notifyMaterials(params: { userIds: string[]; actorId: string | null; message: string; link: string }): Promise<void> {
  try {
    const userIds = [...new Set(params.userIds)].filter((id) => id !== params.actorId);
    if (userIds.length === 0) return;
    const inApp = await filterInAppRecipients(prisma, "MATERIAL_FLOW", userIds);
    if (inApp.length > 0) {
      await prisma.notification.createMany({
        data: inApp.map((userId) => ({ userId, actorId: params.actorId, type: "MATERIAL_FLOW" as const, link: params.link, message: params.message })),
      });
    }
    for (const userId of userIds) {
      try {
        await notifyEmailIfNeeded(userId, "MATERIAL_FLOW", params.message, params.link);
      } catch {
        // 寄信失敗不影響備料操作本身。
      }
    }
  } catch {
    // 通知寫不進去不能讓備料操作失敗。
  }
}

/** 要接備料申請的人:採購與物料管理(沒停用的);一個都沒有才找管理者,免得申請送出去沒人知道。 */
export async function buyerUserIds(): Promise<string[]> {
  const buyers = await prisma.user.findMany({ where: { suspendedAt: null, materialsRole: { in: ["BUYER", "MANAGER"] } }, select: { id: true } });
  if (buyers.length > 0) return buyers.map((u) => u.id);
  return (await prisma.user.findMany({ where: { suspendedAt: null, role: "ADMIN" }, select: { id: true } })).map((u) => u.id);
}
