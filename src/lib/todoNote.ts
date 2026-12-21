import type { BodyRef } from "@/lib/mentions";

/** 待辦事項備註的長度上限(字)。 */
export const TODO_NOTE_MAX = 1000;

/** 待辦事項名稱(文字)的長度上限(字),新增與改名都用這個。 */
export const TODO_TEXT_MAX = 1000;

/** 一筆備註存檔前整理:頭尾空白去掉、空的或太長回 error(一筆備註不能留空,要清掉請刪除這一筆)。 */
export function normalizeNoteEntry(raw: string | null): { text: string } | { error: string } {
  const text = (raw ?? "").trim();
  if (!text) return { error: "請輸入備註的內容" };
  if (text.length > TODO_NOTE_MAX) return { error: `備註太長了(上限 ${TODO_NOTE_MAX} 字)` };
  return { text };
}

/** 改名存檔前整理:換行併成一個空白、頭尾空白去掉;空的或太長回 error(名稱不能留空,要清掉請刪除這一筆)。 */
export function normalizeTodoText(raw: string): { text: string } | { error: string } {
  const text = raw.replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!text) return { error: "請輸入待辦事項的內容" };
  if (text.length > TODO_TEXT_MAX) return { error: `內容太長了(上限 ${TODO_TEXT_MAX} 字)` };
  return { text };
}

/** 寫進稽核紀錄的備註摘要:太長的截斷。 */
export function noteForLog(note: string): string {
  return note.length > 80 ? `${note.slice(0, 80)}…` : note;
}

/** 畫面上一筆備註(待辦事項的備註可以有很多筆,每筆有自己的更新時間)。 */
export type TodoNoteRow = {
  id: string;
  text: string;
  authorName: string | null;
  /** 從舊的單一備註搬過來的:更新時間不詳。 */
  legacy: boolean;
  /** 內文用 # 引用的工作項 / 風險 / 議題;沒有就是空陣列。 */
  refs: BodyRef[];
  createdAt: string;
  /** 改過內容才不同於 createdAt。 */
  updatedAt: string;
};

/** 資料庫的備註列整理成畫面用的,依建立先後排(舊的在上面、新的在下面)。 */
export function toNoteRows(
  entries: { id: string; text: string; authorId: string | null; legacy: boolean; refs?: unknown; createdAt: Date; updatedAt: Date }[],
  nameOf: Map<string, string>
): TodoNoteRow[] {
  return [...entries]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((e) => ({
      id: e.id,
      text: e.text,
      authorName: e.authorId ? (nameOf.get(e.authorId) ?? null) : null,
      legacy: e.legacy,
      refs: parseNoteRefs(e.refs),
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    }));
}

/** 資料庫裡存的 refs(JSON)讀回來;形狀不對的略過,不要因為一筆壞資料整個畫不出來。 */
export function parseNoteRefs(json: unknown): BodyRef[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((r) => {
    if (!r || typeof r !== "object") return [];
    const { kind, id, label } = r as { kind?: unknown; id?: unknown; label?: unknown };
    return (kind === "item" || kind === "risk") && typeof id === "string" && typeof label === "string" && label ? [{ kind, id, label }] : [];
  });
}

/** 備註的 # 引用存檔前先篩:形狀對、內文裡還寫著「#名字」、最多 20 個(是不是這個看板的、看不看得到由伺服器再查)。 */
export function wantedNoteRefs(text: string, refs: unknown): BodyRef[] {
  return parseNoteRefs(refs)
    .filter((r) => text.includes(`#${r.label}`))
    .slice(0, 20)
    .map((r) => ({ ...r, label: r.label.slice(0, 120) }));
}
