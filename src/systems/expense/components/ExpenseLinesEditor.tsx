"use client";

import { Plus, X } from "lucide-react";
import { subjectKey, type ExpenseLine, type SubjectDef } from "@/systems/expense/lib/expense";
import type { NreSubItemInfo } from "@/shared/lib/nreSubItems";

const inputClass =
  "rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

/** 編輯中的一列:金額先當字串收(輸入到一半不要被吃掉),要送出時才轉成數字。 */
export type DraftLine = { subject: string; amount: string; note: string; subItem?: string };

export const toDraftLines = (lines: ExpenseLine[]): DraftLine[] => lines.map((l) => ({ subject: l.subject, amount: String(l.amount), note: l.note ?? "", ...(l.subItem ? { subItem: l.subItem } : {}) }));

/** 編輯中的明細轉成要送出的明細:完全沒填的空白列丟掉,其餘金額轉成數字(沒填或不是數字的記成 0,驗證會擋下並指出是哪一列)。 */
export function fromDraftLines(draft: DraftLine[]): ExpenseLine[] {
  return draft
    .filter((l) => l.subject || l.amount.trim() || l.note.trim())
    .map((l) => ({
      subject: l.subject,
      amount: l.amount.trim() !== "" && Number.isFinite(Number(l.amount)) ? Number(l.amount) : 0,
      ...(l.note.trim() ? { note: l.note.trim() } : {}),
      ...(l.subItem ? { subItem: l.subItem } : {}),
    }));
}

/**
 * 選了「子項」(費用內容說明):子項有綁會計科目、而且在這一類的科目清單裡,就把這一列的科目換成它;
 * 細部資訊還空著(或還是上一個子項帶進來的名稱)就帶入子項名稱。子項是專案管理系統 NRE 報價單與這裡共用的那一份。
 */
export function applySubItem(line: DraftLine, sub: Pick<NreSubItemInfo, "name" | "subject">, subjects: SubjectDef[]): DraftLine {
  const subject = sub.subject && subjects.some((s) => subjectKey(s) === sub.subject) ? sub.subject : line.subject;
  const name = sub.name.slice(0, 200);
  return { ...line, subject, subItem: name, note: !line.note.trim() || line.note === line.subItem ? name : line.note };
}

/** 改回「不指定子項」:子項拿掉,當初帶進細部資訊的名稱沒改過也一起清掉。 */
export function clearSubItem(line: DraftLine): DraftLine {
  const { subItem, ...rest } = line;
  return { ...rest, note: rest.note === subItem ? "" : rest.note };
}

/** 換了會計科目或申請類型之後,原本的子項不在清單裡就拿掉。 */
export function keepSubItem(line: DraftLine, subItems: NreSubItemInfo[]): DraftLine {
  return !line.subItem || subItemsForSubject(subItems, line.subject).some((s) => s.name === line.subItem) ? line : clearSubItem(line);
}

/**
 * 明細下面要列哪些 NRE 項目:跟任一列的會計科目、子項相符的。明細都沒選就全部列出;
 * 項目本身沒標科目 / 子項的,那一項不拿來比(照大項列出)。
 */
export function nreMatchesLines(option: { subject: string; subItem: string }, lines: DraftLine[]): boolean {
  const chosen = lines.filter((l) => l.subject || l.subItem);
  if (chosen.length === 0) return true;
  return chosen.some((l) => (!l.subject || !option.subject || l.subject === option.subject) && (!l.subItem || !option.subItem || l.subItem === option.subItem));
}

/**
 * 這一列選了會計科目之後,可以選的子項:只列掛在這個科目底下的(沒指定科目的子項不列,不然會混進別的科目);
 * 還沒選科目就全部列出(選了掛在某科目的子項,科目會跟著帶出)。
 */
export function subItemsForSubject(subItems: NreSubItemInfo[], subject: string): NreSubItemInfo[] {
  if (!subject) return subItems;
  return subItems.filter((s) => s.subject === subject);
}

type NreFields = { title: string; vendor: string; purpose: string; lines: DraftLine[] };

/**
 * 挑了一個 NRE 報價項目之後,表單要變成什麼:空著的、或還是上一次挑選帶進來沒改過的欄位換成新項目的內容;
 * 使用者自己打過的不蓋掉。明細只動第一列(科目、金額、細部資訊各自照這條);換類型後不在清單裡的科目清掉。
 * 看不到預算金額的人拿到的項目沒有金額(空字串),他打的金額就一直留著。
 */
export function applyNreOption(current: NreFields, picked: NreFields, previous: NreFields | null, allowedSubjects: string[]): NreFields {
  const text = (mine: string, theirs: string, before: string | undefined) => (!mine.trim() || mine === before ? theirs : mine);
  const first = picked.lines[0];
  const before = previous?.lines[0];
  const lines =
    current.lines.length === 0
      ? picked.lines
      : current.lines.map((l, i) => {
          const subject = allowedSubjects.includes(l.subject) ? l.subject : "";
          if (i > 0 || !first) return { ...l, subject };
          const subItem = !l.subItem || l.subItem === before?.subItem ? first.subItem : l.subItem;
          return { subject: text(subject, first.subject, before?.subject), amount: text(l.amount, first.amount, before?.amount), note: text(l.note, first.note, before?.note), ...(subItem ? { subItem } : {}) };
        });
  return {
    title: text(current.title, picked.title, previous?.title),
    vendor: text(current.vendor, picked.vendor, previous?.vendor),
    purpose: text(current.purpose, picked.purpose, previous?.purpose),
    lines,
  };
}

/** 挑選清單要列哪些 NRE 項目:選了「階段」而且它有對應的預算階段就列那些,否則看「預算階段」,都沒選就全部;涵蓋整個專案的一律列。 */
export function nreOptionsFor<T extends { phaseId: string | null }>(options: T[], phases: { id: string; groupId: string | null }[], groupId: string, phaseId: string): T[] {
  const ofGroup = groupId ? phases.filter((p) => p.groupId === groupId).map((p) => p.id) : [];
  const wanted = ofGroup.length > 0 ? ofGroup : phaseId ? [phaseId] : null;
  return wanted ? options.filter((o) => o.phaseId === null || wanted.includes(o.phaseId)) : options;
}

export const draftTotal = (draft: DraftLine[]): number => draft.reduce((t, l) => t + (Number.isFinite(Number(l.amount)) ? Number(l.amount) : 0), 0);

/**
 * 明細編輯:一列一個會計科目(下拉選管理者設定的清單)+ 金額 + 備註,可以新增、刪除多列;下面顯示加總。
 * 已經選了、但不在清單裡的科目(例如 ERP 匯入的、或清單後來改過)仍會留在下拉裡,不會被吃掉。
 */
export function ExpenseLinesEditor({
  lines,
  onChange,
  subjects,
  subItems,
  total,
  totalLabel,
}: {
  lines: DraftLine[];
  onChange: (next: DraftLine[]) => void;
  subjects: SubjectDef[];
  /** 這一類可以選的子項(費用內容說明);有給,每一列就多一個「子項」下拉,選了自動帶出會計科目。 */
  subItems?: NreSubItemInfo[];
  total: number;
  totalLabel: string;
}) {
  const patch = (i: number, p: Partial<DraftLine>) => onChange(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <div data-expense-lines>
      <ul className="space-y-1.5">
        {lines.map((l, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2" data-expense-line={i}>
            <select value={l.subject} onChange={(e) => patch(i, keepSubItem({ ...l, subject: e.target.value }, subItems ?? []))} className={`${inputClass} w-56`} data-line="subject" aria-label="會計科目">
              <option value="">(選會計科目)</option>
              {l.subject && !subjects.some((s) => subjectKey(s) === l.subject) && <option value={l.subject}>{l.subject}</option>}
              {subjects.map((s) => (
                <option key={subjectKey(s)} value={subjectKey(s)}>
                  {subjectKey(s)}
                </option>
              ))}
            </select>
            {subItems && subItems.length > 0 && (
              <select
                value={subItemsForSubject(subItems, l.subject).find((s) => s.name === l.subItem)?.id ?? ""}
                onChange={(e) => {
                  const sub = subItems.find((x) => x.id === e.target.value);
                  onChange(lines.map((line, k) => (k !== i ? line : sub ? applySubItem(line, sub, subjects) : clearSubItem(line))));
                }}
                className={`${inputClass} w-44`}
                data-line="subitem"
                aria-label="子項"
                title="先選會計科目,再選這個科目底下的子項(費用內容說明);選了會帶入細部資訊"
              >
                <option value="">{l.subject ? "(不指定子項)" : "(先選科目,或直接選子項)"}</option>
                {subItemsForSubject(subItems, l.subject).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {!l.subject && s.subject ? ` · ${s.subject}` : ""}
                  </option>
                ))}
              </select>
            )}
            <input type="number" min={1} step={1} value={l.amount} onChange={(e) => patch(i, { amount: e.target.value })} placeholder="金額" className={`${inputClass} w-32 text-right`} data-line="amount" aria-label="金額(台幣,元)" />
            <input value={l.note} onChange={(e) => patch(i, { note: e.target.value })} maxLength={200} placeholder="細部資訊(品名、用途、數量…)" className={`${inputClass} min-w-[12rem] flex-[2]`} data-line="note" aria-label="細部資訊" />
            <button type="button" onClick={() => onChange(lines.filter((_, k) => k !== i))} aria-label="刪除這一列" data-line-remove className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30">
              <X size={14} />
            </button>
            {subjects.find((s) => subjectKey(s) === l.subject)?.note && (
              <p className="w-full pl-1 text-[11px] text-neutral-400 dark:text-neutral-500" data-line-hint>
                {subjects.find((s) => subjectKey(s) === l.subject)?.note}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange([...lines, { subject: "", amount: "", note: "" }])}
          data-line-add
          className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <Plus size={12} /> 新增一列
        </button>
        <span className="text-sm text-neutral-700 dark:text-neutral-200" data-lines-total>
          {totalLabel}:<span className="font-semibold tabular-nums">{total.toLocaleString("zh-TW")}</span> 元
        </span>
      </div>
    </div>
  );
}
