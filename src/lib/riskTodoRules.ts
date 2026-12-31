/**
 * 風險 / 議題待辦事項:誰能勾完成、誰能直接填工時。伺服器檢查與畫面共用。
 */

/** 有負責人(處理者)時只有負責人能勾完成 / 取消完成,管理者可以代勾;沒指定負責人的誰都能勾。 */
export function canCompleteRiskTodo(todo: { assigneeId: string | null }, user: { userId: string; role: string }): boolean {
  return !todo.assigneeId || todo.assigneeId === user.userId || user.role === "ADMIN";
}

/** 協作單位的成員:所屬單位列在這筆待辦事項的協作單位裡。 */
export function isRiskTodoCollaborator(unitCodes: string[], userUnitCode: string | null): boolean {
  return !!userUnitCode && unitCodes.includes(userUnitCode);
}
