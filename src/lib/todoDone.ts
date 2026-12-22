/**
 * 待辦事項(工作項的與風險 / 議題的)切成完成時,記下完成時間與是誰;取消完成就清掉。
 * 已經完成的再按一次完成,保留第一次的紀錄。
 */

type Operator = { name: string; impersonatorName?: string; delegation?: boolean };

/** 完成者要怎麼寫:代理人代勾的寫清楚;管理者切換視角時,動手的是管理者。 */
export function doneByLabel(session: Operator): string {
  if (!session.impersonatorName) return session.name;
  return session.delegation ? `${session.name}(代理人 ${session.impersonatorName} 代)` : session.impersonatorName;
}

/** 切換完成狀態要寫進資料庫的欄位。 */
export function doneData(done: boolean, wasDone: boolean, session: Operator, now: Date = new Date()) {
  if (!done) return { done, doneAt: null, doneByName: null };
  return wasDone ? { done } : { done, doneAt: now, doneByName: doneByLabel(session) };
}
