/**
 * 代理人:有人指定你當他的代理人,你就可以在個人資料選「代理 他」,以他的身分處理工作項與簽核。
 * 跟管理者的「切換使用者視角」用同一套登入狀態(多記一個 delegation 旗標),所以代理期間畫面、權限都跟對方一樣;
 * 不一樣的是:紀錄會註記是代理人代為操作,而且代理人不能刪除資料、不能改對方的密碼與個人資料、不能再指定代理人。
 * 純邏輯,三個系統共用。
 */

/** 這筆代理設定現在有沒有效:沒填到期日 = 直到取消;有填的話,到期日(台北日曆日)當天還有效。 */
export function delegationActive(endDate: string | null, today: string): boolean {
  return endDate === null || endDate >= today;
}

/** 指定代理人時能不能指定這個人,回傳不能的原因(可以就 null)。 */
export function addDelegateError(
  session: { userId: string; impersonatorId?: string },
  targetId: string,
  targetExists: boolean,
  endDate: string | null,
  today: string
): string | null {
  if (session.impersonatorId) return "代操作 / 代理期間不能設定代理人,請先退出";
  if (!targetExists) return "找不到這個使用者";
  if (targetId === session.userId) return "不能指定自己當代理人";
  if (endDate !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return "到期日的格式不正確";
    if (endDate < today) return "到期日不能早於今天";
  }
  return null;
}

/** 開始代理時能不能切換,回傳不能的原因(可以就 null)。 */
export function startDelegationError(
  session: { userId: string; impersonatorId?: string },
  principalId: string,
  setting: { endDate: string | null } | null,
  today: string
): string | null {
  if (session.impersonatorId) return "目前已經在代操作 / 代理中,請先退出再切換";
  if (principalId === session.userId) return "不能代理自己";
  if (!setting) return "對方沒有指定你當代理人";
  if (!delegationActive(setting.endDate, today)) return "這個代理已經到期";
  return null;
}

export const DELEGATE_DELETE_BLOCKED = "代理人不能刪除資料,請原本的人自己處理";

/** 代理人代寫的留言 / 更新要記的名字(畫面上標「代理人 X 代寫」);不是代理就是 null。 */
export function viaNameOf(session: { delegation?: boolean; impersonatorName?: string } | null): string | null {
  return session?.delegation ? (session.impersonatorName ?? null) : null;
}
