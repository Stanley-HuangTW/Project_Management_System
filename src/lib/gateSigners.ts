/** 必簽單位帶入的簽核人要怎麼跟現況對齊。純函式。 */
export function planSigners(rows: { userId: string; required: boolean; decision: string | null }[], holders: string[]) {
  const want = new Set(holders);
  const have = new Set(rows.map((r) => r.userId));
  const gone = rows.filter((r) => r.required && !want.has(r.userId));
  return {
    add: [...want].filter((id) => !have.has(id)),
    /** 原本是手動加的,現在同時是必簽單位的人。 */
    require: rows.filter((r) => !r.required && want.has(r.userId)).map((r) => r.userId),
    /** 換掉的人:還沒表態就拿掉。 */
    remove: gone.filter((r) => r.decision === null).map((r) => r.userId),
    /** 換掉的人:已經簽過的留著當紀錄,改成一般簽核人。 */
    release: gone.filter((r) => r.decision !== null).map((r) => r.userId),
  };
}
