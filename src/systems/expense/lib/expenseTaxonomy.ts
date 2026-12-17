/**
 * 簽核設定頁的「NRE 大項 → 會計科目 → 子項」三階編輯用的純邏輯:把會計科目清單與子項(專案管理系統 NRE 報價單共用的那一份)
 * 組成一棵樹讓管理者在畫面上增修刪,存檔時再算出要對子項做哪些新增、修改、刪除。
 *
 * 科目存成「代碼 名稱」一個字串(subjectKey),子項掛在科目的 key 上;所以科目改了代碼或名稱,底下的子項要跟著改掛的 key。
 * 刪掉的科目,底下的子項改成「不指定科目」(申請時只有還沒選會計科目才選得到),不跟著刪。
 */
import { subjectKey, type SubjectDef } from "@/shared/lib/expenseSubjects";

export type SubItemLite = { id: string; name: string; subject: string };

/** 畫面上的一個子項。id 有值 = 資料庫裡已經有;orig 是載入時的名稱與掛的科目(算有沒有改);moved = 它的科目被刪掉了。 */
export type SubRow = { uid: string; id?: string; name: string; orig?: { name: string; subject: string }; moved?: boolean };
/** 畫面上的一個會計科目(含它底下的子項)。origKey / origCategory 是載入時的科目 key 與預算類別。 */
export type SubjectRow = SubjectDef & { uid: string; origKey?: string; origCategory?: string; subs: SubRow[] };
/** 一個 NRE 大項:會計科目,加上沒掛在任何科目底下的子項(orphans)。 */
export type TypeRows = { subjects: SubjectRow[]; orphans: SubRow[] };

export function buildTypeRows(subjects: SubjectDef[], items: SubItemLite[]): TypeRows {
  const keys = new Set(subjects.map(subjectKey));
  const sub = (i: SubItemLite): SubRow => ({ uid: `i${i.id}`, id: i.id, name: i.name, orig: { name: i.name, subject: i.subject } });
  return {
    subjects: subjects.map((s, n) => ({ ...s, uid: `s${n}`, origKey: subjectKey(s), origCategory: s.category ?? "", subs: items.filter((i) => i.subject === subjectKey(s)).map(sub) })),
    orphans: items.filter((i) => !keys.has(i.subject)).map(sub),
  };
}

/** 存檔用:拿掉畫面專用的欄位,留下純會計科目。 */
export function toSubjectDefs(rows: SubjectRow[]): SubjectDef[] {
  return rows.map((r) => {
    const def: SubjectDef = { code: r.code, name: r.name, note: r.note };
    if (r.category) def.category = r.category;
    return def;
  });
}

export type SubItemOps = { upserts: { id?: string; subject: string; name: string }[]; deletes: string[] };

/**
 * 存檔時對子項要做的事:新增(沒有 id)、修改(名稱或掛的科目變了;科目改了代碼 / 名稱、或預算類別改了,底下的也要重存,
 * 因為子項屬哪個 NRE 類別是依科目的預算類別算的)、刪除(原本有、畫面上沒有了,或名稱清空)。
 */
export function planSubItemOps(rows: TypeRows, initialItems: SubItemLite[]): SubItemOps {
  const upserts: SubItemOps["upserts"] = [];
  const keep = new Set<string>();
  for (const s of rows.subjects) {
    const key = subjectKey(s);
    const catChanged = (s.category ?? "") !== (s.origCategory ?? "");
    for (const sub of s.subs) {
      const name = sub.name.trim();
      if (!name) continue;
      if (!sub.id) {
        upserts.push({ subject: key, name });
        continue;
      }
      keep.add(sub.id);
      if (name !== sub.orig?.name || key !== sub.orig?.subject || catChanged) upserts.push({ id: sub.id, subject: key, name });
    }
  }
  for (const sub of rows.orphans) {
    const name = sub.name.trim();
    if (!name) continue;
    if (!sub.id) {
      upserts.push({ subject: "", name });
      continue;
    }
    keep.add(sub.id);
    // 科目被刪掉的子項改成不指定科目;本來就掛在清單外的科目、只是改名的,維持原本掛的。
    const desired = sub.moved ? "" : (sub.orig?.subject ?? "");
    if (name !== sub.orig?.name || desired !== (sub.orig?.subject ?? "")) upserts.push({ id: sub.id, subject: desired, name });
  }
  return { upserts, deletes: initialItems.filter((i) => !keep.has(i.id)).map((i) => i.id) };
}
