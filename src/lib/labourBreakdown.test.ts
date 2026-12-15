import { describe, expect, it } from "vitest";
import { buildLabourSheet, type PhaseRow, type SlotRow } from "./labourSheet";
import { flattenLabourBreakdown } from "./labourBreakdown";

const phases: PhaseRow[] = [
  { id: "p1", name: "EVT", startDate: "2027-01-01", endDate: "2027-02-28", itemId: null },
  { id: "p2", name: "DVT", startDate: "2027-03-01", endDate: "2027-03-31", itemId: null },
];
const slot = (id: string, discipline: string, months: Record<string, number>): SlotRow => ({
  id, discipline, label: id, func: "", userId: null, ownerName: "", description: "", months,
});
const units = [
  { code: "EE", label: "EE 電機", order: 0 },
  { code: "ME", label: "ME 機構", order: 1 },
  { code: "SW", label: "SW 軟體", order: 2 },
];
const rates = { EE: 100000, ME: 80000, SW: 90000 };
const labels = new Map(units.map((u) => [u.code, u.label]));

describe("flattenLabourBreakdown", () => {
  const sheet = buildLabourSheet(
    phases,
    [slot("a", "EE", { "2027-01": 1, "2027-02": 1, "2027-03": 0.5 }), slot("b", "ME", { "2027-02": 1 })],
    rates,
    units
  );
  const rows = flattenLabourBreakdown(sheet, labels);

  it("只列有人月的階段 × 單位,附單位顯示名稱", () => {
    expect(rows.every((r) => r.personMonths > 0)).toBe(true);
    expect(rows.find((r) => r.phaseId === "p1" && r.discipline === "EE")).toMatchObject({ disciplineName: "EE 電機", personMonths: 2, amount: 200000 });
    expect(rows.find((r) => r.discipline === "SW")).toBeUndefined();
  });

  it("每個階段各單位金額加起來 = 那個階段人力估算(syncFromSheet 寫的 Math.round(phase.amount))", () => {
    for (const phase of sheet.byPhase) {
      const sum = rows.filter((r) => r.phaseId === phase.phaseId).reduce((t, r) => t + r.amount, 0);
      expect(sum).toBe(Math.round(phase.amount));
    }
  });
});
