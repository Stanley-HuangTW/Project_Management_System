import type { CostCategory, Prisma } from "@prisma/client";
import { NRE_COST_CATEGORY, type NreCategoryKey } from "@/lib/nre";
import { PLAN_NOTE } from "@/lib/budgetApproval";

/**
 * 把「已經核准的」預算內容寫進核准預算(Budget)。不做權限檢查——呼叫的人要自己確認已經核准過
 * (例如費用申請系統的「專案預算申請單」最後一關核准時,在自己的 transaction 裡呼叫)。
 *
 * 三種內容:
 *  1. NRE 報價列(nreLineIds):每一筆的金額加進那一階段、那一類的核准預算,並記下帶入了多少(appliedAmount)。
 *     已經帶入、金額後來改了的,只補差額(新金額 − 帶入的金額,可以是負的)並更新 appliedAmount;沒變的略過。
 *  2. 人力估算(includeLabourEstimate):各階段的人力表估算(BudgetEstimate LABOUR)變成核准預算。
 *  3. 材料估算(includeMaterialEstimate):各階段的樣機 BOM 估算(BudgetEstimate MATERIAL)變成核准預算。
 *
 * 人力、材料兩類有兩個來源:估算(人力表 / BOM)與 NRE 報價(研發人力工時 / 打樣與樣品)。勾了「帶入估算」的那一類,
 * 核准預算 = 估算 + 這個階段所有已帶入的 NRE 報價金額,所以之後再核準估算,不會把已帶入的報價蓋掉。
 * 沒勾的那一類,NRE 報價的差額就直接加在現有的核准預算上。
 */
export const NRE_NOTE = "由 NRE 報價單帶入";

export type ApplyNreLine = {
  id: string;
  /** null = 涵蓋整個專案(只有委託開發),沒有階段可以帶入。 */
  phaseId: string | null;
  category: NreCategoryKey;
  amount: number;
  appliedAmount: number | null;
};

export type ApplyBudgetRow = { phaseId: string; category: CostCategory; amount: number; note: string | null };
export type ApplyEstimateRow = { phaseId: string; category: string; amount: number };

export type ApplyPlanInput = {
  /** 這塊看板的所有階段。 */
  phaseIds: string[];
  /** 這塊看板所有 NRE 報價列(算「已帶入多少」用)。 */
  allLines: ApplyNreLine[];
  /** 這次要帶入的(必須是 allLines 的一部分)。 */
  selectedLineIds: string[];
  budgets: ApplyBudgetRow[];
  estimates: ApplyEstimateRow[];
  includeLabourEstimate: boolean;
  includeMaterialEstimate: boolean;
};

export type BudgetWrite =
  | { kind: "set"; phaseId: string; category: CostCategory; before: number; amount: number; note: string; plan: boolean }
  | { kind: "delete"; phaseId: string; category: CostCategory; before: number };

export type ApplyPlan = {
  /** 這些 NRE 列的 appliedAmount 要改成多少。 */
  lineUpdates: { id: string; appliedAmount: number }[];
  budgetWrites: BudgetWrite[];
  skipped: { lineId: string; reason: string }[];
};

const keyOf = (phaseId: string, category: string) => `${phaseId}|${category}`;

/** 純邏輯:算出要改哪些 NRE 列的 appliedAmount、要寫哪些核准預算。不碰資料庫,整個測得到。 */
export function planApplyApprovedBudget(input: ApplyPlanInput): ApplyPlan {
  const lineById = new Map(input.allLines.map((l) => [l.id, l]));
  const skipped: ApplyPlan["skipped"] = [];
  const lineUpdates: ApplyPlan["lineUpdates"] = [];
  const delta = new Map<string, number>();
  const finalApplied = new Map<string, number>(input.allLines.map((l) => [l.id, l.appliedAmount ?? 0]));

  for (const id of new Set(input.selectedLineIds)) {
    const line = lineById.get(id);
    if (!line) {
      skipped.push({ lineId: id, reason: "不是這塊看板的報價" });
      continue;
    }
    if (!line.phaseId) {
      skipped.push({ lineId: id, reason: "涵蓋整個專案的委託開發沒有階段,不能帶入單一階段的核准預算" });
      continue;
    }
    const target = Math.max(0, Math.round(line.amount));
    const change = target - (line.appliedAmount ?? 0);
    if (change === 0 && line.appliedAmount !== null) {
      skipped.push({ lineId: id, reason: "已經帶入、金額沒變" });
      continue;
    }
    if (change === 0) {
      skipped.push({ lineId: id, reason: "金額是 0" });
      continue;
    }
    lineUpdates.push({ id, appliedAmount: target });
    finalApplied.set(id, target);
    const k = keyOf(line.phaseId, NRE_COST_CATEGORY[line.category]);
    delta.set(k, (delta.get(k) ?? 0) + change);
  }

  // 每個階段、每一類「已帶入的 NRE 報價」合計(這次帶入之後)。
  const nreSum = new Map<string, number>();
  for (const l of input.allLines) {
    if (!l.phaseId) continue;
    const k = keyOf(l.phaseId, NRE_COST_CATEGORY[l.category]);
    nreSum.set(k, (nreSum.get(k) ?? 0) + (finalApplied.get(l.id) ?? 0));
  }
  const budgetOf = new Map(input.budgets.map((b) => [keyOf(b.phaseId, b.category), b]));
  const estimateOf = new Map(input.estimates.map((e) => [keyOf(e.phaseId, e.category), e.amount]));
  const budgetWrites: BudgetWrite[] = [];

  const write = (phaseId: string, category: CostCategory, amount: number, note: string, plan: boolean) => {
    const before = budgetOf.get(keyOf(phaseId, category))?.amount ?? 0;
    if (amount <= 0) {
      if (budgetOf.has(keyOf(phaseId, category))) budgetWrites.push({ kind: "delete", phaseId, category, before });
      return;
    }
    if (before === amount && budgetOf.get(keyOf(phaseId, category))?.note === note) return;
    budgetWrites.push({ kind: "set", phaseId, category, before, amount, note, plan });
  };

  // 勾了「帶入估算」的類別:有估算的階段(或現有核准預算本來就是算出來的),核准預算 = 估算 + 已帶入的 NRE 報價。
  // 手填的核准預算、而且沒有估算的,不歸這條管,走下面「NRE 差額加在現有核准預算上」。
  const planned: [CostCategory, boolean][] = [
    ["LABOUR", input.includeLabourEstimate],
    ["MATERIAL", input.includeMaterialEstimate],
  ];
  const plannedKeys = new Set<string>();
  for (const [category, on] of planned) {
    if (!on) continue;
    const planNote = PLAN_NOTE[category as "LABOUR" | "MATERIAL"];
    for (const phaseId of input.phaseIds) {
      const k = keyOf(phaseId, category);
      const estimate = estimateOf.get(k);
      const nre = nreSum.get(k) ?? 0;
      if (estimate !== undefined) {
        plannedKeys.add(k);
        write(phaseId, category, estimate + nre, planNote, true);
      } else if (budgetOf.get(k)?.note === planNote) {
        // 估算沒了(人月拿掉、BOM 清空):算出來的那一份拿掉,只剩已帶入的 NRE 報價。
        plannedKeys.add(k);
        write(phaseId, category, nre, NRE_NOTE, false);
      }
    }
  }

  // 其他情形:NRE 差額直接加在現有的核准預算上(手填的、已經帶入的都留著)。
  for (const [k, change] of delta) {
    if (plannedKeys.has(k)) continue;
    const [phaseId, category] = k.split("|") as [string, CostCategory];
    const existing = budgetOf.get(k);
    const before = existing?.amount ?? 0;
    const note = existing?.note && existing.note !== NRE_NOTE ? existing.note : NRE_NOTE;
    write(phaseId, category, Math.max(0, before + change), note, false);
  }

  return { lineUpdates, budgetWrites, skipped };
}

export type ApplyApprovedBudgetOptions = {
  /** 要帶入的 NRE 報價列 id(必須是這塊看板的)。 */
  nreLineIds: string[];
  includeLabourEstimate: boolean;
  includeMaterialEstimate: boolean;
  /** 核准的人(寫進核准預算的 approvedById;沒有就不寫)。 */
  approvedById: string;
  /** 核准的時間,預設現在。 */
  approvedAt?: Date;
};

export type ApplyApprovedBudgetResult = ApplyPlan & {
  /** 寫了幾筆核准預算(新增 / 修改 / 刪除)。 */
  changed: number;
};

/**
 * 在呼叫端的 transaction 裡把核准的預算內容寫進核准預算。任何一步丟例外,呼叫端的 transaction 就整個 rollback。
 * 不檢查權限、不寫稽核紀錄、不 revalidate:這些由呼叫端(已經確認核准)自己做。
 */
export async function applyApprovedBudget(
  tx: Prisma.TransactionClient,
  boardId: string,
  options: ApplyApprovedBudgetOptions
): Promise<ApplyApprovedBudgetResult> {
  const [phases, lines] = await Promise.all([
    tx.budgetPhase.findMany({ where: { boardId }, select: { id: true } }),
    tx.nreLine.findMany({ where: { boardId }, select: { id: true, phaseId: true, category: true, amount: true, appliedAmount: true } }),
  ]);
  const phaseIds = phases.map((p) => p.id);
  const [budgets, estimates] = await Promise.all([
    tx.budget.findMany({ where: { phaseId: { in: phaseIds } }, select: { phaseId: true, category: true, amount: true, note: true } }),
    tx.budgetEstimate.findMany({ where: { phaseId: { in: phaseIds } }, select: { phaseId: true, category: true, amount: true } }),
  ]);

  const plan = planApplyApprovedBudget({
    phaseIds,
    allLines: lines,
    selectedLineIds: options.nreLineIds,
    budgets: budgets.flatMap((b) => (b.phaseId ? [{ phaseId: b.phaseId, category: b.category, amount: b.amount, note: b.note }] : [])),
    estimates: estimates.map((e) => ({ phaseId: e.phaseId, category: e.category, amount: e.amount })),
    includeLabourEstimate: options.includeLabourEstimate,
    includeMaterialEstimate: options.includeMaterialEstimate,
  });

  const approvedAt = options.approvedAt ?? new Date();
  for (const update of plan.lineUpdates) {
    await tx.nreLine.update({ where: { id: update.id }, data: { appliedAmount: update.appliedAmount } });
  }
  for (const w of plan.budgetWrites) {
    if (w.kind === "delete") {
      await tx.budget.deleteMany({ where: { phaseId: w.phaseId, category: w.category } });
      continue;
    }
    await tx.budget.upsert({
      where: { phaseId_category: { phaseId: w.phaseId, category: w.category } },
      create: { phaseId: w.phaseId, category: w.category, amount: w.amount, note: w.note, approvedAt, approvedById: options.approvedById, createdById: options.approvedById },
      update: { amount: w.amount, note: w.note, approvedAt, approvedById: options.approvedById },
    });
  }
  return { ...plan, changed: plan.budgetWrites.length };
}
