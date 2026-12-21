import { getSession } from "@/shared/lib/session";
import { UserError } from "@/shared/lib/userError";
import { DELEGATE_DELETE_BLOCKED } from "@/shared/lib/delegation";

/**
 * 刪除類的動作(deleteXxx、purgeXxx)開頭呼叫:代理人代理期間不能刪除資料。
 * 不是代理就什麼都不做。三個系統共用——各系統自己的刪除動作也要加(有 source-scan 測試檢查專案管理的)。
 */
export async function blockDeleteWhenDelegating(): Promise<void> {
  const session = await getSession();
  if (session?.delegation) throw new UserError(DELEGATE_DELETE_BLOCKED);
}
