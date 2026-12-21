/**
 * 人力、材料預算的核準:人力規劃表、樣機 BOM 是 DM 估的,算出來的金額先放在「估算」,
 * 總經理核準之後才變成「核准預算」。純邏輯,伺服器端與畫面共用。
 */

export type ApprovalCategory = "LABOUR" | "MATERIAL";

export const APPROVAL_CATEGORIES: ApprovalCategory[] = ["LABOUR", "MATERIAL"];

/** 核準後寫進核准預算的備註,沿用以前「由…計算」的字樣——畫面與匯出靠它認出這一格是算出來的。 */
export const PLAN_NOTE: Record<ApprovalCategory, string> = {
  LABOUR: "由人力表計算",
  MATERIAL: "由 BOM 表計算",
};

export const APPROVAL_LABEL: Record<ApprovalCategory, string> = { LABOUR: "研發人力", MATERIAL: "材料" };

export type ApprovalRow = {
  phaseId: string;
  phaseName: string;
  category: ApprovalCategory;
  /** DM 估的(人力表 / 樣機 BOM 算出來的);沒有 = 0。 */
  estimate: number;
  /** 目前的核准預算;還沒有 = 0。 */
  approved: number;
  approvedAt: string | null;
  approvedByName: string | null;
  /** 估算跟核准預算不一樣,等總經理核準。 */
  pending: boolean;
};

type PhaseInput = { id: string; name: string };
type EstimateInput = { phaseId: string; category: string; amount: number };
type BudgetInput = {
  phaseId: string | null;
  category: string;
  amount: number;
  note: string | null;
  approvedAt: Date | string | null;
  approvedByName: string | null;
};

function isApprovalCategory(category: string): category is ApprovalCategory {
  return category === "LABOUR" || category === "MATERIAL";
}

/**
 * 每個階段 × 人力 / 材料一列:有估算,或有一筆「算出來」的核准預算(估算沒了,核準會把它拿掉)才列。
 * 使用者手填的核准預算、而且沒有估算的,不歸這裡管。順序跟階段一樣,同一階段人力在前。
 */
export function approvalRows(phases: PhaseInput[], estimates: EstimateInput[], budgets: BudgetInput[]): ApprovalRow[] {
  const rows: ApprovalRow[] = [];
  for (const phase of phases) {
    for (const category of APPROVAL_CATEGORIES) {
      const estimate = estimates.find((e) => e.phaseId === phase.id && e.category === category);
      const budget = budgets.find((b) => b.phaseId === phase.id && b.category === category && isApprovalCategory(b.category));
      const planDriven = budget?.note === PLAN_NOTE[category];
      if (!estimate && !planDriven) continue;
      const estimateAmount = estimate?.amount ?? 0;
      const approved = budget?.amount ?? 0;
      rows.push({
        phaseId: phase.id,
        phaseName: phase.name,
        category,
        estimate: estimateAmount,
        approved,
        approvedAt: budget?.approvedAt ? new Date(budget.approvedAt).toISOString() : null,
        approvedByName: budget?.approvedByName ?? null,
        pending: estimateAmount !== approved,
      });
    }
  }
  return rows;
}
