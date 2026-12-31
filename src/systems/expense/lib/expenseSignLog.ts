/**
 * 簽核歷程:送出、核准、退回、重新送出、撤回每一步都留一筆,不覆蓋。送出那一筆另外存當下的內容,
 * 前後兩次送出比一下,就知道項目與金額改了什麼。費用申請與預算申請單共用。純函式,寫資料庫在 expenseSignLogServer。
 */
import type { BudgetLine } from "@/systems/expense/lib/expenseBudget";
import type { ExpenseLine } from "@/systems/expense/lib/expense";

export type ExpenseSignAction =
  | "SUBMIT"
  | "APPROVE"
  | "RETURN_PREVIOUS"
  | "RETURN_APPLICANT"
  | "WITHDRAW"
  | "SETTLE_SUBMIT"
  | "SETTLE_APPROVE"
  | "SETTLE_RETURN"
  | "SETTLE_WITHDRAW";

/** 送出當下的內容:欄位、明細(項目與金額)、合計。 */
export type SignSnapshot = {
  fields: { label: string; value: string }[];
  items: { key: string; label: string; amount: number; detail: string }[];
  total: number;
};

const money = (n: number) => n.toLocaleString("zh-TW");

/** 同樣的 key 出現第二次以上時加上序號,兩列才不會互相蓋掉。 */
function numbered(items: SignSnapshot["items"]): SignSnapshot["items"] {
  const seen = new Map<string, number>();
  return items.map((i) => {
    const n = seen.get(i.key) ?? 0;
    seen.set(i.key, n + 1);
    return { ...i, key: `${i.key}#${n}` };
  });
}

export function expenseSnapshot(r: {
  title: string;
  typeLabel: string;
  boardName: string;
  phaseName: string | null;
  lines: ExpenseLine[];
  amount: number;
  purpose: string;
  startDate: string | null;
  endDate: string | null;
  costDate: string;
  destination: string | null;
  vendor: string | null;
}): SignSnapshot {
  return {
    fields: [
      { label: "申請名稱", value: r.title },
      { label: "申請類型", value: r.typeLabel },
      { label: "專案", value: r.boardName },
      { label: "預算階段", value: r.phaseName ?? "" },
      { label: "用途說明", value: r.purpose },
      { label: "費用產生日期", value: r.costDate },
      { label: "出差地點", value: r.destination ?? "" },
      { label: "期間", value: [r.startDate, r.endDate].filter(Boolean).join(" ~ ") },
      { label: "廠商", value: r.vendor ?? "" },
    ],
    items: numbered(
      r.lines.map((l) => ({ key: `${l.subject}|${l.subItem ?? ""}`, label: [l.subject, l.subItem].filter(Boolean).join(" · "), amount: l.amount, detail: l.note ?? "" }))
    ),
    total: r.amount,
  };
}

export function budgetSnapshot(lines: BudgetLine[], total: number, note: string): SignSnapshot {
  return {
    fields: [{ label: "說明", value: note }],
    items: numbered(
      lines.map((l) => ({
        key: [l.source, l.nreLineId ?? "", l.phaseId, l.nreLineId ? "" : l.label, l.source === "ADDITION" ? l.description : ""].join("|"),
        label: `${l.phaseName} · ${l.label} · ${l.description}`,
        amount: l.amount,
        detail: (l.source === "ADDITION" ? l.reason : l.vendor) ?? "",
      }))
    ),
    total,
  };
}

/** 前後兩次送出改了什麼,一句一件;沒改就是空陣列。 */
export function diffSnapshots(before: SignSnapshot, after: SignSnapshot): string[] {
  const out: string[] = [];
  const shown = (v: string) => v || "(空白)";
  const oldFields = new Map(before.fields.map((f) => [f.label, f.value]));
  for (const f of after.fields) {
    const was = oldFields.get(f.label) ?? "";
    if (was !== f.value) out.push(`${f.label}:${shown(was)} → ${shown(f.value)}`);
  }
  const oldItems = new Map(before.items.map((i) => [i.key, i]));
  const kept = new Set(after.items.map((i) => i.key));
  for (const i of after.items) {
    const was = oldItems.get(i.key);
    if (!was) {
      out.push(`新增「${i.label}」${money(i.amount)} 元`);
      continue;
    }
    if (was.amount !== i.amount) out.push(`「${i.label}」金額 ${money(was.amount)} → ${money(i.amount)} 元`);
    if (was.detail !== i.detail) out.push(`「${i.label}」說明:${shown(was.detail)} → ${shown(i.detail)}`);
  }
  for (const i of before.items) if (!kept.has(i.key)) out.push(`刪除「${i.label}」(原 ${money(i.amount)} 元)`);
  if (before.total !== after.total) out.push(`合計:${money(before.total)} → ${money(after.total)} 元`);
  return out;
}

/** 資料庫裡的一筆歷程。 */
export type SignEventRow = {
  id: string;
  action: ExpenseSignAction;
  stepLabel: string;
  actorName: string;
  viaName: string | null;
  note: string;
  snapshot: unknown;
  createdAt: Date;
};

export type SignEventDto = {
  id: string;
  action: ExpenseSignAction;
  title: string;
  stepLabel: string;
  actorName: string;
  viaName: string | null;
  note: string;
  at: string;
  /** 重新送出時跟上一次送出比,改了什麼;其他動作是 null。 */
  changes: string[] | null;
};

const TITLES: Record<Exclude<ExpenseSignAction, "SUBMIT">, string> = {
  APPROVE: "核准",
  RETURN_PREVIOUS: "退回前一關",
  RETURN_APPLICANT: "退回申請人",
  WITHDRAW: "撤回申請",
  SETTLE_SUBMIT: "送出核銷(超過預估,等再次同意)",
  SETTLE_APPROVE: "再次同意核銷",
  SETTLE_RETURN: "退回核銷",
  SETTLE_WITHDRAW: "撤回核銷",
};

const isSnapshot = (v: unknown): v is SignSnapshot => !!v && typeof v === "object" && Array.isArray((v as SignSnapshot).items) && Array.isArray((v as SignSnapshot).fields);

/** rows 要照發生順序。 */
export function buildHistory(rows: SignEventRow[]): SignEventDto[] {
  let previous: SignSnapshot | null = null;
  let submitted = false;
  return rows.map((r) => {
    let title: string;
    let changes: string[] | null = null;
    if (r.action === "SUBMIT") {
      title = submitted ? "修改後重新送出" : "送出";
      const snapshot = isSnapshot(r.snapshot) ? r.snapshot : null;
      if (submitted && previous && snapshot) changes = diffSnapshots(previous, snapshot);
      submitted = true;
      previous = snapshot;
    } else {
      title = r.stepLabel ? `${r.stepLabel} ${TITLES[r.action]}` : TITLES[r.action];
    }
    return { id: r.id, action: r.action, title, stepLabel: r.stepLabel, actorName: r.actorName, viaName: r.viaName, note: r.note, at: r.createdAt.toISOString(), changes };
  });
}

/** 最後一步是「退回前一關」時:誰(哪一關)退的、為什麼,給現在要重看的那一位。 */
export function returnedToMe(history: SignEventDto[]): { by: string; stepLabel: string; note: string } | null {
  const last = history.at(-1);
  return last?.action === "RETURN_PREVIOUS" ? { by: last.actorName, stepLabel: last.stepLabel, note: last.note } : null;
}
