import { describe, expect, it } from "vitest";
import { PLAN_NOTE, approvalRows } from "./budgetApproval";

const phases = [
  { id: "p1", name: "EVT" },
  { id: "p2", name: "DVT" },
];

const budget = (phaseId: string, category: string, amount: number, note: string | null, approvedAt: string | null = null) => ({
  phaseId,
  category,
  amount,
  note,
  approvedAt,
  approvedByName: approvedAt ? "王總" : null,
});

describe("approvalRows", () => {
  it("有估算、還沒核準過 = 待核準,核准預算算 0", () => {
    const rows = approvalRows(phases, [{ phaseId: "p1", category: "LABOUR", amount: 1000 }], []);
    expect(rows).toEqual([
      { phaseId: "p1", phaseName: "EVT", category: "LABOUR", estimate: 1000, approved: 0, approvedAt: null, approvedByName: null, pending: true },
    ]);
  });

  it("估算跟核准預算一樣就不是待核準,並帶出誰核準的", () => {
    const rows = approvalRows(
      phases,
      [{ phaseId: "p1", category: "MATERIAL", amount: 500 }],
      [budget("p1", "MATERIAL", 500, PLAN_NOTE.MATERIAL, "2026-12-10T01:00:00.000Z")]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ pending: false, approved: 500, approvedByName: "王總", approvedAt: "2026-12-10T01:00:00.000Z" });
  });

  it("核準之後 DM 又改了估算:核准預算維持舊的,算待核準", () => {
    const rows = approvalRows(
      phases,
      [{ phaseId: "p1", category: "LABOUR", amount: 1200 }],
      [budget("p1", "LABOUR", 1000, PLAN_NOTE.LABOUR, "2026-12-10T01:00:00.000Z")]
    );
    expect(rows[0]).toMatchObject({ estimate: 1200, approved: 1000, pending: true });
  });

  it("估算沒了、但有一筆算出來的核准預算:要等核準才會拿掉,所以算待核準", () => {
    const rows = approvalRows(phases, [], [budget("p2", "LABOUR", 800, PLAN_NOTE.LABOUR)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ phaseId: "p2", estimate: 0, approved: 800, pending: true });
  });

  it("使用者手填的核准預算、又沒有估算:不歸核準管", () => {
    expect(approvalRows(phases, [], [budget("p1", "MATERIAL", 300, "手動設定")])).toEqual([]);
    expect(approvalRows(phases, [], [budget("p1", "LABOUR", 300, null)])).toEqual([]);
  });

  it("依階段順序、同一階段人力在前,其他類別不列", () => {
    const rows = approvalRows(
      phases,
      [
        { phaseId: "p2", category: "MATERIAL", amount: 1 },
        { phaseId: "p1", category: "MATERIAL", amount: 2 },
        { phaseId: "p1", category: "LABOUR", amount: 3 },
      ],
      [budget("p1", "TRAVEL", 9, PLAN_NOTE.LABOUR)]
    );
    expect(rows.map((r) => `${r.phaseId}:${r.category}`)).toEqual(["p1:LABOUR", "p1:MATERIAL", "p2:MATERIAL"]);
  });
});
