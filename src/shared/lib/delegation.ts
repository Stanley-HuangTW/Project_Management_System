/**
 * 代理人:有人指定你當他的代理人,你就可以在個人資料選「代理 他」,以他的身分處理工作項與簽核。
 * 跟管理者的「切換使用者視角」用同一套登入狀態(多記一個 delegation 旗標),所以代理期間畫面、權限都跟對方一樣;
 * 不一樣的是:紀錄會註記是代理人代為操作,而且代理人不能刪除資料、不能改對方的密碼與個人資料、不能再指定代理人。
 * 純邏輯,三個系統共用。
 */

/** 代理起訖,台北時間 "YYYY-MM-DDTHH:mm";沒填那一端 = 不限。 */
export type DelegationPeriod = { startAt: string | null; endAt: string | null };

/** 現在的台北時間 "YYYY-MM-DDTHH:mm"(跟起訖同格式,字串就能比大小)。 */
export function taipeiStamp(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 16);
}

/** 給人看的寫法:2026-12-25 09:00。 */
export function formatStamp(stamp: string): string {
  return stamp.replace("T", " ");
}

/** 「12/25 09:00 起 ~ 12/31 18:00 止」這類說明;兩端都沒填是「不限期間」。 */
export function periodLabel({ startAt, endAt }: DelegationPeriod): string {
  if (!startAt && !endAt) return "不限期間";
  return [startAt ? `${formatStamp(startAt)} 起` : "即日起", endAt ? `${formatStamp(endAt)} 止` : "直到取消"].join(" ~ ");
}

export type DelegationStatus = "pending" | "active" | "expired";

/** 還沒開始 / 生效中 / 已結束。起訖當下那一分鐘都算有效。 */
export function delegationStatus({ startAt, endAt }: DelegationPeriod, now: string): DelegationStatus {
  if (endAt && now > endAt) return "expired";
  if (startAt && now < startAt) return "pending";
  return "active";
}

export function delegationActive(period: DelegationPeriod, now: string): boolean {
  return delegationStatus(period, now) === "active";
}

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** 指定代理人時能不能指定這個人,回傳不能的原因(可以就 null)。 */
export function addDelegateError(
  session: { userId: string; impersonatorId?: string },
  targetId: string,
  targetExists: boolean,
  { startAt, endAt }: DelegationPeriod,
  now: string
): string | null {
  if (session.impersonatorId) return "代操作 / 代理期間不能設定代理人,請先退出";
  if (!targetExists) return "找不到這個使用者";
  if (targetId === session.userId) return "不能指定自己當代理人";
  if (startAt !== null && !STAMP.test(startAt)) return "開始時間的格式不正確";
  if (endAt !== null && !STAMP.test(endAt)) return "結束時間的格式不正確";
  if (endAt !== null && endAt <= now) return "結束時間要晚於現在";
  if (startAt !== null && endAt !== null && endAt <= startAt) return "結束時間要晚於開始時間";
  return null;
}

/** 開始代理時能不能切換,回傳不能的原因(可以就 null)。 */
export function startDelegationError(
  session: { userId: string; impersonatorId?: string },
  principalId: string,
  setting: DelegationPeriod | null,
  now: string
): string | null {
  if (session.impersonatorId) return "目前已經在代操作 / 代理中,請先退出再切換";
  if (principalId === session.userId) return "不能代理自己";
  if (!setting) return "對方沒有指定你當代理人";
  const status = delegationStatus(setting, now);
  if (status === "expired") return "這個代理已經結束";
  if (status === "pending") return `這個代理還沒開始(${formatStamp(setting.startAt!)} 起)`;
  return null;
}

export const DELEGATE_DELETE_BLOCKED = "代理人不能刪除資料,請原本的人自己處理";

/** 代理人代寫的留言 / 更新要記的名字(畫面上標「代理人 X 代寫」);不是代理就是 null。 */
export function viaNameOf(session: { delegation?: boolean; impersonatorName?: string } | null): string | null {
  return session?.delegation ? (session.impersonatorName ?? null) : null;
}
