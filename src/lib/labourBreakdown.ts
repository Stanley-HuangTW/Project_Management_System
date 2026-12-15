import type { Discipline } from "@/lib/labourPlan";
import { prisma } from "@/shared/lib/prisma";
import { loadOrgUnits } from "@/shared/lib/orgUnitsServer";
import { loadSlotRates } from "@/lib/labourRate";
import { buildLabourSheet, type LabourSheet, type PhaseRow, type SlotRow } from "@/lib/labourSheet";

/**
 * 這塊看板的人力表,依目前的人月、個人月薪與單位標準月薪算成「階段 × 單位」的人月與金額。
 * 人力預算的「估算」(BudgetEstimate LABOUR)與預算申請單列出的人力明細都從這裡算,兩邊的數字才對得上。
 * 不做權限檢查;不是 "use server" 檔案,伺服器端的程式可以直接呼叫。
 */
export async function buildBoardLabourSheet(boardId: string): Promise<{ sheet: LabourSheet; unitLabels: Map<Discipline, string> }> {
  const [phaseRows, slotRows, rateRows, units] = await Promise.all([
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" } }),
    prisma.labourSlot.findMany({ where: { boardId }, include: { months: true } }),
    prisma.disciplineRate.findMany(),
    loadOrgUnits(),
  ]);
  const rates: Record<Discipline, number> = Object.fromEntries(rateRows.map((r) => [r.discipline, r.monthlySalary]));

  const phases: PhaseRow[] = phaseRows.map((p) => ({
    id: p.id,
    name: p.name,
    startDate: p.startDate,
    endDate: p.endDate,
    itemId: p.itemId,
  }));
  const slots: SlotRow[] = slotRows.map((s) => ({
    id: s.id,
    discipline: s.discipline,
    label: s.label,
    func: s.func,
    userId: s.userId,
    ownerName: "",
    description: "",
    months: Object.fromEntries(s.months.map((m) => [m.month, Number(m.fte)])),
  }));

  const sheet = buildLabourSheet(phases, slots, rates, units, await loadSlotRates(slots));
  return { sheet, unitLabels: new Map(units.map((u) => [u.code, u.label])) };
}

export type LabourBreakdownRow = {
  phaseId: string;
  phaseName: string;
  /** 單位代碼(EE、ME…)。 */
  discipline: Discipline;
  /** 單位顯示名稱(EE 電機…)。 */
  disciplineName: string;
  personMonths: number;
  amount: number;
};

/**
 * 預算申請單用:這塊看板各階段各單位的人力(人月與金額),只列有人月的。
 * 每個階段各列的金額加起來,就是那個階段人力估算(BudgetEstimate LABOUR)的金額——同一份計算。
 * 不做權限檢查,由呼叫的人自己確認能不能看。
 */
export async function labourBreakdownForBoard(boardId: string): Promise<LabourBreakdownRow[]> {
  const { sheet, unitLabels } = await buildBoardLabourSheet(boardId);
  return flattenLabourBreakdown(sheet, unitLabels);
}

/** 純邏輯:把人力表的「階段 × 單位」攤平成列。 */
export function flattenLabourBreakdown(sheet: LabourSheet, unitLabels: Map<Discipline, string>): LabourBreakdownRow[] {
  return sheet.byPhase.flatMap((phase) =>
    phase.byDiscipline
      .filter((d) => d.personMonths > 0 || d.amount > 0)
      .map((d) => ({
        phaseId: phase.phaseId,
        phaseName: phase.phaseName,
        discipline: d.discipline,
        disciplineName: unitLabels.get(d.discipline) ?? d.discipline,
        personMonths: d.personMonths,
        amount: d.amount,
      }))
  );
}
