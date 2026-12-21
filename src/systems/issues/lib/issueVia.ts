import { getSession } from "@/shared/lib/session";
import { viaNameOf } from "@/shared/lib/delegation";

/**
 * 目前這個動作是不是代理人代為做的:是就回代理人的名字(紀錄、簽核存起來,畫面標「代理人 X 代寫 / 代簽」),
 * 本人自己做、或沒有登入狀態(排程同步)就是 null。不在 "use server" 檔案裡。
 */
export async function currentViaName(): Promise<string | null> {
  try {
    return viaNameOf(await getSession());
  } catch {
    return null; // 排程、背景同步沒有 request,也就沒有代理
  }
}
