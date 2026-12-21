import type { CostCategory } from "@prisma/client";
import { COST_CATEGORIES } from "@/lib/budget";

/**
 * 預算頁的「預估費用」:各類別 = NRE 報價單的金額 + 人力規劃表(研發人力)/ 樣機 BOM × 樣機計畫(樣機製作)算出來的估算。
 * 這些都是「估」的,要經過預算申請單核准才進核准預算——所以每一類記下已經進了多少、還沒進多少。純邏輯。
 */

type NreInput = {
  byCategory: Partial<Record<CostCategory, number>>;
  appliedByCategory: Partial<Record<CostCategory, number>>;
  unappliedByCategory: Partial<Record<CostCategory, number>>;
};
type ApprovalRowInput = { category: string; estimate: number; approved: number };

export type EstimateCell = {
  /** 預估費用合計 = nre + plan。 */
  total: number;
  /** NRE 報價單的金額。 */
  nre: number;
  /** 人力規劃表(研發人力)或樣機 BOM × 樣機計畫(樣機製作)的估算;其他類別是 0。 */
  plan: number;
  /** 已經進核准預算的部分 / 還沒進的部分(兩者相加 = total)。 */
  applied: number;
  unapplied: number;
  /** 都進了 / 部分進了 / 都沒進。 */
  state: "in" | "partial" | "out";
};

export function estimateByCategory(nre: NreInput, approvalRows: ApprovalRowInput[]): Partial<Record<CostCategory, EstimateCell>> {
  const out: Partial<Record<CostCategory, EstimateCell>> = {};
  for (const category of COST_CATEGORIES) {
    const nreAmount = Math.round(nre.byCategory[category] ?? 0);
    const nreApplied = Math.round(nre.appliedByCategory[category] ?? 0);
    const rows = category === "LABOUR" || category === "MATERIAL" ? approvalRows.filter((r) => r.category === category) : [];
    const plan = Math.round(rows.reduce((t, r) => t + r.estimate, 0));
    const approved = rows.reduce((t, r) => t + r.approved, 0);
    // 核准預算 = 估算 + 已帶入的 NRE 報價(見 budgetApply),所以估算進了多少 = 核准預算扣掉已帶入的報價,夾在 0 ~ 估算之間。
    const planApplied = Math.min(plan, Math.max(0, Math.round(approved) - nreApplied));
    const total = nreAmount + plan;
    if (total <= 0) continue;
    const applied = Math.min(total, nreApplied + planApplied);
    out[category] = {
      total,
      nre: nreAmount,
      plan,
      applied,
      unapplied: total - applied,
      state: applied >= total ? "in" : applied > 0 ? "partial" : "out",
    };
  }
  return out;
}

/** 各類別預估費用加總。 */
export function estimateTotal(cells: Partial<Record<CostCategory, EstimateCell>>): number {
  return Object.values(cells).reduce((t, c) => t + (c?.total ?? 0), 0);
}

/** 合併幾個類別(D 委外設計 + 委外認證)的預估費用成一格;全部都沒有就是 undefined。 */
export function combineEstimates(cells: (EstimateCell | undefined)[]): EstimateCell | undefined {
  const list = cells.filter((c): c is EstimateCell => !!c);
  if (list.length === 0) return undefined;
  const sum = (pick: (c: EstimateCell) => number) => list.reduce((t, c) => t + pick(c), 0);
  const total = sum((c) => c.total);
  const applied = sum((c) => c.applied);
  return { total, nre: sum((c) => c.nre), plan: sum((c) => c.plan), applied, unapplied: total - applied, state: applied >= total ? "in" : applied > 0 ? "partial" : "out" };
}
