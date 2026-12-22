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

export type SubItemOps = { upserts: { uid: string; id?: string; subject: string; name: string }[]; deletes: string[] };

/** 不指定區的子項實際掛的科目:科目被刪掉的變成不指定;本來就掛在清單外科目的維持原本掛的。 */
const orphanSubject = (sub: SubRow): string => (sub.moved ? "" : (sub.orig?.subject ?? ""));

/**
 * 存檔時對子項要做的事:新增(沒有 id)、修改(名稱或掛的科目變了;科目改了代碼 / 名稱、或預算類別改了,底下的也要重存,
 * 因為子項屬哪個 NRE 類別是依科目的預算類別算的)、刪除(原本有、畫面上沒有了,或名稱清空)。
 * 呼叫的人要先做刪除、再做修改、最後新增,名稱才不會跟即將消失的那一筆撞在一起。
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
        upserts.push({ uid: sub.uid, subject: key, name });
        continue;
      }
      keep.add(sub.id);
      if (name !== sub.orig?.name || key !== sub.orig?.subject || catChanged) upserts.push({ uid: sub.uid, id: sub.id, subject: key, name });
    }
  }
  for (const sub of rows.orphans) {
    const name = sub.name.trim();
    if (!name) continue;
    if (!sub.id) {
      upserts.push({ uid: sub.uid, subject: "", name });
      continue;
    }
    keep.add(sub.id);
    const desired = orphanSubject(sub);
    if (name !== sub.orig?.name || desired !== (sub.orig?.subject ?? "")) upserts.push({ uid: sub.uid, id: sub.id, subject: desired, name });
  }
  // 刪掉又打了同一個科目、同一個名稱的,就是原本那一筆:沿用它的 id(報價單上選了它的列才不會變成沒有子項)。
  const removed = initialItems.filter((i) => !keep.has(i.id));
  for (const u of upserts) {
    if (u.id) continue;
    const at = removed.findIndex((i) => i.subject === u.subject && i.name === u.name);
    if (at >= 0) u.id = removed.splice(at, 1)[0].id;
  }
  return { upserts, deletes: removed.map((i) => i.id) };
}

/** 畫面上出問題的地方:targets 是要標紅的欄位(見 fieldKey)。 */
export type TaxonomyProblem = { targets: string[]; message: string };

/** 欄位代號:scope 是申請類型(科目的 uid 只在一個類型裡不重複)。 */
export const fieldKey = (scope: string, uid: string, field: "code" | "name" | "sub"): string => `${scope}:${uid}:${field}`;

/**
 * 存檔前檢查一個大項的科目與子項。子項只有在**同一個會計科目(代碼 + 名稱)底下**同名才算重複;
 * 不同科目底下的同名子項是不同的項目。回傳每一個問題與要標示的欄位。
 */
export function findTaxonomyProblems(scope: string, scopeLabel: string, rows: TypeRows): TaxonomyProblem[] {
  const out: TaxonomyProblem[] = [];
  if (rows.subjects.length === 0) out.push({ targets: [`${scope}:subjects`], message: `${scopeLabel}:至少要有一個會計科目` });

  const byKey = new Map<string, SubjectRow[]>();
  for (const [n, s] of rows.subjects.entries()) {
    const key = subjectKey(s);
    if (!key) {
      out.push({ targets: [fieldKey(scope, s.uid, "code"), fieldKey(scope, s.uid, "name")], message: `${scopeLabel} › 第 ${n + 1} 個會計科目:代碼與名稱都是空白,請填寫或刪掉這一列` });
      continue;
    }
    byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  for (const [key, same] of byKey) {
    if (same.length > 1) out.push({ targets: same.flatMap((s) => [fieldKey(scope, s.uid, "code"), fieldKey(scope, s.uid, "name")]), message: `${scopeLabel} › 會計科目「${key}」重複了` });
  }

  const groups = new Map<string, { subject: string; name: string; uids: string[] }>();
  const add = (subject: string, sub: SubRow) => {
    const name = sub.name.trim();
    if (!name) return;
    const id = JSON.stringify([subject, name]);
    const g = groups.get(id) ?? { subject, name, uids: [] };
    g.uids.push(sub.uid);
    groups.set(id, g);
  };
  for (const s of rows.subjects) for (const sub of s.subs) add(subjectKey(s), sub);
  for (const sub of rows.orphans) add(orphanSubject(sub), sub);
  for (const g of groups.values()) {
    if (g.uids.length > 1) {
      out.push({ targets: g.uids.map((uid) => fieldKey(scope, uid, "sub")), message: `${scopeLabel} › ${g.subject || "不指定科目"} › 子項「${g.name}」重複:同一個會計科目底下不能有兩個同名的子項` });
    }
  }
  return out;
}

/** 子項存成功之後,把畫面上那一列記成「資料庫裡已經有」,再存一次才不會當成新的(或把它當成不見了而刪掉)。 */
export function markSubSaved(rows: TypeRows, uid: string, id: string, subject: string, name: string): TypeRows {
  const mark = (sub: SubRow): SubRow => (sub.uid === uid ? { ...sub, id, orig: { name, subject }, moved: false } : sub);
  return { subjects: rows.subjects.map((s) => ({ ...s, subs: s.subs.map(mark) })), orphans: rows.orphans.map(mark) };
}

/** 子項刪成功之後,畫面上還指著它的列(名稱清空的)忘掉那個 id。 */
export function forgetSubs(rows: TypeRows, ids: ReadonlySet<string>): TypeRows {
  const forget = (sub: SubRow): SubRow => (sub.id && ids.has(sub.id) ? { uid: sub.uid, name: sub.name } : sub);
  return { subjects: rows.subjects.map((s) => ({ ...s, subs: s.subs.map(forget) })), orphans: rows.orphans.map(forget) };
}
