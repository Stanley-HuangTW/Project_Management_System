/**
 * 簽核的人看的「專案預算與這次花費」:專案(全部階段)各大項(I01–I05)的核准預算、已發生、已核准・尚未發生,
 * 加上這次要簽的金額,還剩多少、超不超過;以及這次花費在子項(NRE 估算)裡占多少。純函式。
 */
import { EXPENSE_TYPES, type ExpenseRequestType } from "@/systems/expense/lib/expense";

/** 預算是照費用類別記帳的;每個類別屬於哪個大項(跟 NRE 報價帶入預算的對應一致,人力不算)。 */
const TYPE_OF_CATEGORY: Record<string, ExpenseRequestType> = {
  MATERIAL: "PROTO",
  OTHER: "EQUIPMENT",
  TOOLING: "TOOLING",
  OUTSOURCING: "THIRD_PARTY",
  CERTIFICATION: "THIRD_PARTY",
  TRAVEL: "TRAVEL",
};

export const typeOfCategory = (category: string): ExpenseRequestType | null => TYPE_OF_CATEGORY[category] ?? null;

export type Usage = {
  budget: number;
  /** 不含這次。 */
  spent: number;
  /** 不含這次。 */
  committed: number;
  thisAmount: number;
  /** 預算 − 已發生 − 尚未發生 − 這次(負的就是超出)。 */
  remaining: number;
  /** 超過核准預算(沒有核准預算但有花費也算)。 */
  over: boolean;
};

export type CategoryUsage = Usage & { type: ExpenseRequestType };

function usage(budget: number, spent: number, committed: number, thisAmount: number): Usage {
  const used = spent + committed + thisAmount;
  return { budget, spent, committed, thisAmount, remaining: budget - used, over: used > budget };
}

type Money = { category: string; amount: number };

/**
 * spent / committed 要先把這張申請自己已經記的帳拿掉,不然會算兩次。
 * categories:有預算、有花費或是這次這一項的大項,照 I01 → I05。
 */
export function buildApprovalBudget(input: { budgets: Money[]; commitments: Money[]; expenses: Money[]; category: string; thisAmount: number }): { categories: CategoryUsage[]; total: Usage; current: CategoryUsage | null } {
  const sum = (rows: Money[], type: ExpenseRequestType) => rows.filter((r) => typeOfCategory(r.category) === type).reduce((t, r) => t + r.amount, 0);
  const mine = typeOfCategory(input.category);
  const all = EXPENSE_TYPES.map((type) => ({ type, ...usage(sum(input.budgets, type), sum(input.expenses, type), sum(input.commitments, type), type === mine ? input.thisAmount : 0) }));
  const categories = all.filter((c) => c.type === mine || c.budget > 0 || c.spent + c.committed > 0);
  const add = (pick: (c: Usage) => number) => all.reduce((t, c) => t + pick(c), 0);
  return {
    categories,
    total: usage(add((c) => c.budget), add((c) => c.spent), add((c) => c.committed), add((c) => c.thisAmount)),
    current: all.find((c) => c.type === mine) ?? null,
  };
}

/** 子項(或歸屬的那個 NRE 項目):估算來自 NRE 報價單,earlier 是其他已核准的申請。 */
export type SubUsage = { name: string; estimate: number; earlier: number; thisAmount: number; remaining: number; over: boolean };

export function subUsage(name: string, estimate: number, earlier: number, thisAmount: number): SubUsage {
  return { name, estimate, earlier, thisAmount, remaining: estimate - earlier - thisAmount, over: estimate > 0 && earlier + thisAmount > estimate };
}

/** 占比(整數百分比);分母是 0 回 null。 */
export const percentOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);
