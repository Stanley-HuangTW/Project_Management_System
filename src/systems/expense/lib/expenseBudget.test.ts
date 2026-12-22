import { describe, expect, it } from "vitest";
import { budgetLinesTotal, budgetSnapshotProblem, buildBudgetLines, buildManualLines, manualCategoryOfLabel, manualSnapshotProblem, normalizeBudgetLines, type BudgetBuildInput, type ManualCell } from "./expenseBudget";

const phases = [
  { id: "p1", name: "EVT1" },
  { id: "p2", name: "EVT2" },
];
const base: BudgetBuildInput = { phases, nreLines: [], estimates: [], budgets: [] };

describe("buildBudgetLines", () => {
  it("NRE 報價:還沒帶入的列出全額;已帶入且沒變的不列;改了金額的列出差額", () => {
    const r = buildBudgetLines({
      ...base,
      nreLines: [
        { id: "a", phaseId: "p1", category: "PROTOTYPE", description: "PCB 打樣", vendor: null, amount: 100_000, appliedAmount: null },
        { id: "b", phaseId: "p1", category: "TOOLING", description: "外殼鋼模", vendor: "甲廠", amount: 500_000, appliedAmount: 500_000 },
        { id: "c", phaseId: "p2", category: "CERTIFICATION", description: "CE", vendor: null, amount: 300_000, appliedAmount: 200_000 },
      ],
    });
    // 標籤是「類別代碼 + NRE 類別名稱」;專案管理改類別顯示名稱不影響這個測試,只比對代碼。
    expect(r.lines.map((l) => [l.nreLineId, l.amount, l.previous, l.label.slice(0, 3)])).toEqual([
      ["a", 100_000, 0, "I01"],
      ["c", 300_000, 200_000, "I04"],
    ]);
    expect(budgetLinesTotal(r.lines)).toBe(200_000);
  });

  it("NRE 列帶子項(費用內容說明)與會計科目,預算申請單列出來", () => {
    const r = buildBudgetLines({
      ...base,
      nreLines: [
        { id: "a", phaseId: "p1", category: "PROTOTYPE", description: "PCB 打樣", vendor: null, amount: 100, appliedAmount: null, subject: "6360 材料費", subItemName: "PCB 製作" },
        { id: "b", phaseId: "p1", category: "TOOLING", description: "鋼模", vendor: null, amount: 200, appliedAmount: null },
      ],
    });
    expect(r.lines[0]).toMatchObject({ subject: "6360 材料費", subItemName: "PCB 製作" });
    expect(r.lines[1].subject).toBeUndefined();
    expect(normalizeBudgetLines(JSON.parse(JSON.stringify(r.lines)))[0]).toMatchObject({ subject: "6360 材料費", subItemName: "PCB 製作" });
  });

  it("涵蓋整個專案的委託開發沒有階段:不列、說明原因", () => {
    const r = buildBudgetLines({ ...base, nreLines: [{ id: "x", phaseId: null, category: "COMMISSIONED", description: "整案委外", vendor: null, amount: 1_000_000, appliedAmount: null }] });
    expect(r.lines).toEqual([]);
    expect(r.skipped[0].description).toBe("整案委外");
  });

  it("人力 / BOM 估算:跟已核準的不一樣才列;已核準的 = 核准預算 − 已帶入的報價", () => {
    const r = buildBudgetLines({
      ...base,
      nreLines: [{ id: "n", phaseId: "p1", category: "LABOUR", description: "外部工時", vendor: null, amount: 100, appliedAmount: 100 }],
      estimates: [
        { phaseId: "p1", category: "LABOUR", amount: 1000 },
        { phaseId: "p2", category: "LABOUR", amount: 500 },
        { phaseId: "p1", category: "MATERIAL", amount: 800 },
      ],
      budgets: [
        { phaseId: "p1", category: "LABOUR", amount: 1100, note: "由人力表計算" },
        { phaseId: "p1", category: "MATERIAL", amount: 300, note: "由 BOM 表計算" },
      ],
    });
    expect(r.lines.map((l) => [l.source, l.phaseName, l.amount, l.previous])).toEqual([
      ["MATERIAL", "EVT1", 800, 300],
      ["LABOUR", "EVT2", 500, 0],
    ]);
  });

  it("人力估算那一列附上各單位的人月與費用明細;其他來源沒有", () => {
    const r = buildBudgetLines({
      ...base,
      estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }, { phaseId: "p1", category: "MATERIAL", amount: 500 }],
      labourBreakdown: [
        { phaseId: "p1", disciplineName: "EE 電機", personMonths: 2, amount: 600 },
        { phaseId: "p1", disciplineName: "SW 軟體", personMonths: 3, amount: 400 },
        { phaseId: "p2", disciplineName: "ME 機構", personMonths: 1, amount: 9 },
      ],
    });
    const labour = r.lines.find((l) => l.source === "LABOUR")!;
    expect(labour.details).toEqual([
      { label: "EE 電機", personMonths: 2, amount: 600 },
      { label: "SW 軟體", personMonths: 3, amount: 400 },
    ]);
    expect(labour.details!.reduce((t, d) => t + d.amount, 0)).toBe(labour.amount);
    expect(r.lines.find((l) => l.source === "MATERIAL")!.details).toBeUndefined();
    expect(normalizeBudgetLines(JSON.parse(JSON.stringify(r.lines))).find((l) => l.source === "LABOUR")!.details).toHaveLength(2);
  });

  it("手填的核准預算(備註不是「由…計算」)不算已核準的估算", () => {
    const r = buildBudgetLines({ ...base, estimates: [{ phaseId: "p1", category: "LABOUR", amount: 1000 }], budgets: [{ phaseId: "p1", category: "LABOUR", amount: 1000, note: null }] });
    expect(r.lines[0].previous).toBe(0);
  });
});

describe("budgetSnapshotProblem", () => {
  const line = { source: "NRE" as const, nreLineId: "a", phaseId: "p1", phaseName: "EVT1", label: "A 打樣與樣品", description: "PCB", vendor: null, amount: 100, previous: 0 };
  it("一樣就沒問題", () => {
    expect(budgetSnapshotProblem([line], [{ ...line }])).toBeNull();
  });
  it("金額變了、多了、少了都要擋", () => {
    expect(budgetSnapshotProblem([line], [{ ...line, amount: 120 }])).toContain("變動");
    expect(budgetSnapshotProblem([line], [])).toContain("重新送出");
    expect(budgetSnapshotProblem([], [line])).toContain("多了");
  });
});

describe("手動設定預算(差旅、其他)", () => {
  const cells: ManualCell[] = [
    { phaseId: "p1", phaseName: "EVT1", category: "TRAVEL", current: 50000 },
    { phaseId: "p1", phaseName: "EVT1", category: "OTHER", current: 0 },
  ];
  it("跟目前一樣的不列;不一樣的列出設定後金額與之前已核准的", () => {
    const r = buildManualLines([{ phaseId: "p1", category: "TRAVEL", amount: 50000 }, { phaseId: "p1", category: "OTHER", amount: 120000, description: "測試設備" }], cells);
    if ("error" in r) throw new Error(r.error);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ source: "MANUAL", label: "I02 物料設備-測試", amount: 120000, previous: 0, description: "測試設備" });
    expect(budgetLinesTotal(r.lines)).toBe(120000);
  });
  it("階段 / 類別不對、金額不是整數、重複設定都擋下", () => {
    expect("error" in buildManualLines([{ phaseId: "x", category: "TRAVEL", amount: 1 }], cells)).toBe(true);
    expect("error" in buildManualLines([{ phaseId: "p1", category: "MATERIAL", amount: 1 }], cells)).toBe(true);
    expect("error" in buildManualLines([{ phaseId: "p1", category: "TRAVEL", amount: 1.5 }], cells)).toBe(true);
    expect("error" in buildManualLines([{ phaseId: "p1", category: "TRAVEL", amount: -1 }], cells)).toBe(true);
    expect("error" in buildManualLines([{ phaseId: "p1", category: "TRAVEL", amount: 1 }, { phaseId: "p1", category: "TRAVEL", amount: 2 }], cells)).toBe(true);
  });
  it("核准時:自動列比對不看手動列;手動列要目前核准預算跟送出時一樣", () => {
    const manual = [{ source: "MANUAL" as const, nreLineId: null, phaseId: "p1", phaseName: "EVT1", label: "E 出差費用", description: "x", vendor: null, amount: 80000, previous: 50000 }];
    expect(budgetSnapshotProblem(manual, [])).toBeNull();
    expect(manualSnapshotProblem(manual, cells)).toBeNull();
    expect(manualSnapshotProblem(manual, [{ ...cells[0], current: 60000 }, cells[1]])).toContain("變動");
  });

  it("手動列的類別只看名稱:改代碼之前送出的單(E / B)跟現在的(I05 / I02)都認得", () => {
    expect(manualCategoryOfLabel("E 出差費用")).toBe("TRAVEL");
    expect(manualCategoryOfLabel("I05 出差費用")).toBe("TRAVEL");
    expect(manualCategoryOfLabel("B 物料設備-測試")).toBe("OTHER");
    expect(manualCategoryOfLabel("I02 物料設備-測試")).toBe("OTHER");
    expect(manualCategoryOfLabel("I01 樣機製作")).toBeNull();
  });
});

describe("normalizeBudgetLines", () => {
  it("格式不對的列丟掉", () => {
    expect(normalizeBudgetLines([{ source: "NRE", phaseId: "p", amount: 1, previous: 0 }, { source: "X" }, null])).toHaveLength(1);
    expect(normalizeBudgetLines("x")).toEqual([]);
  });
});
