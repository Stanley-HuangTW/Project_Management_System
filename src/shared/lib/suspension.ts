/**
 * 停用帳號(離職、但工作還沒人接):帳號、指派與紀錄全部保留,但這個人不能登入、不會收到通知與信、
 * 不會出現在新指派的人選裡;畫面上名字後面標「(停用)」,方便看出哪些工作項還掛在他身上、需要交接。
 * 隨時可以啟用。純邏輯,三個系統共用。
 */

export const SUSPENDED_SUFFIX = "(停用)";
export const SUSPENDED_LOGIN_MESSAGE = "這個帳號已停用,請洽管理者";

/** 給人選清單用:停用的人標上「(停用)」並帶 suspended 旗標(選單靠它不讓人新選)。 */
export function asPickerUser<T extends { name: string; suspendedAt: Date | string | null }>(
  user: T
): Omit<T, "suspendedAt"> & { suspended: boolean } {
  const { suspendedAt, ...rest } = user;
  const suspended = suspendedAt !== null;
  return { ...rest, name: suspended ? `${user.name}${SUSPENDED_SUFFIX}` : user.name, suspended };
}

/** 選單能選的人:停用的不列,但「目前已經選著的」要留著,不然畫面會變成空白。 */
export function pickable<T extends { id: string; suspended?: boolean }>(users: T[], selectedId?: string | null): T[] {
  return users.filter((u) => !u.suspended || u.id === selectedId);
}

/**
 * 主管鏈上停用的人跳過:簽核不能停在一個沒辦法登入的人身上,改由他的上一層主管簽。
 * 回傳的資料只有 supervisorId 改指到第一個沒停用的上層(整條都停用就是沒有主管)。
 */
export function skipSuspendedSupervisors<T extends { id: string; supervisorId: string | null }>(
  users: T[],
  suspended: ReadonlySet<string>
): T[] {
  if (suspended.size === 0) return users;
  const supervisorOf = new Map(users.map((u) => [u.id, u.supervisorId]));
  return users.map((u) => {
    let next = u.supervisorId;
    const seen = new Set<string>([u.id]);
    while (next && suspended.has(next) && !seen.has(next)) {
      seen.add(next);
      next = supervisorOf.get(next) ?? null;
    }
    return next === u.supervisorId ? u : { ...u, supervisorId: next && !suspended.has(next) ? next : null };
  });
}
