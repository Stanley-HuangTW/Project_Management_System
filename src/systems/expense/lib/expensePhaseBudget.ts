/**
 * 某個預算階段、某個費用類別的預算對照:核准預算、已核准・尚未發生(已承諾)、已發生,
 * 加上這張申請的預估,算出還剩多少、超不超過。純函式。只提醒不擋。
 */
export type PhaseCategoryNumbers = { budget: number; committed: number; spent: number };

export type PhaseBudgetCheck = {
  budget: number;
  committed: number;
  spent: number;
  /** 這張申請的預估(已經算進已承諾 / 已發生的申請,不要再加一次:傳 0)。 */
  thisAmount: number;
  /** 預估後的用量:已承諾 + 已發生 + 這張。 */
  projected: number;
  remaining: number;
  /** 這個階段這個類別還沒有核准預算。 */
  noBudget: boolean;
  /** 超過核准預算(沒有核准預算但有花費也算超過)。 */
  over: boolean;
};

export function checkPhaseBudget(n: PhaseCategoryNumbers | undefined, thisAmount: number): PhaseBudgetCheck {
  const b = n ?? { budget: 0, committed: 0, spent: 0 };
  const projected = b.committed + b.spent + thisAmount;
  return { ...b, thisAmount, projected, remaining: b.budget - projected, noBudget: b.budget <= 0, over: projected > b.budget };
}

/** 一句提醒(沒超過回 null)。 */
export function phaseBudgetWarning(c: PhaseBudgetCheck, phaseName: string, categoryLabel: string): string | null {
  if (!c.over) return null;
  if (c.noBudget) return `「${phaseName}」的「${categoryLabel}」還沒有核准預算,這筆費用沒有預算可以對照`;
  return `這筆加上已核准・尚未發生與已發生,會超過「${phaseName}」的「${categoryLabel}」核准預算 ${(c.projected - c.budget).toLocaleString("zh-TW")} 元`;
}

/** 費用產生日期落在哪個階段的起訖日:有一個就回那個階段;好幾個重疊就回第一個;都不在回 null。 */
export function phaseForDate(phases: { id: string; startDate: string; endDate: string }[], date: string): string | null {
  return phases.find((p) => p.startDate <= date && date <= p.endDate)?.id ?? null;
}
