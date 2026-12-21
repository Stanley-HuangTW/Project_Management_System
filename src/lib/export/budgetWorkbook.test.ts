import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildBudgetWorkbook, sheetNameOf, type SheetSpec } from "./budgetWorkbook";
import { bomSheet, budgetSheet, inclusiveDays, labourMatrixSheet, labourPhaseSheet, labourPlanSheet, nreSheet, protoSheet, sortByPhase } from "./budgetExportSheets";
import type { BomNode } from "@/lib/bom";

async function load(sheets: SheetSpec[]) {
  const buffer = await buildBudgetWorkbook({ boardName: "示範專案", scopeLabel: "整個專案", exportedOn: "2026-12-17", sheets });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb;
}

describe("sheetNameOf", () => {
  it("去掉 Excel 不允許的字元、最長 31 字、不重複(不分大小寫)", () => {
    const used = new Set<string>();
    expect(sheetNameOf("NRE/報價:單", used)).toBe("NRE_報價_單");
    expect(sheetNameOf("nre/報價:單", used)).toBe("nre_報價_單_2");
    expect(sheetNameOf("x".repeat(40), used)).toHaveLength(31);
    expect(sheetNameOf("", used)).toBe("工作表");
  });
});

describe("buildBudgetWorkbook", () => {
  const spec: SheetSpec = {
    name: "階段預算",
    title: "階段預算(整個專案)",
    columns: [{ header: "階段" }, { header: "核准預算", kind: "money" }, { header: "人月", kind: "number" }],
    rows: [["POC", 1000, 1.5], ["EVT", 2500, null]],
    totals: true,
  };

  it("一張表一個工作表:標題、表頭、資料、合計列(SUM 公式附算好的值)", async () => {
    const wb = await load([spec, { name: "空的", title: "空", columns: [{ header: "a" }], rows: [] }]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["階段預算", "空的"]);
    const ws = wb.getWorksheet("階段預算")!;
    expect(ws.getCell(1, 1).text).toBe("示範專案 整個專案 階段預算(整個專案)");
    expect(ws.getCell(2, 1).text).toContain("2026-12-17");
    expect([1, 2, 3].map((c) => ws.getCell(4, c).text)).toEqual(["階段", "核准預算", "人月"]);
    expect([ws.getCell(5, 1).text, ws.getCell(5, 2).value]).toEqual(["POC", 1000]);
    expect(ws.getCell(7, 1).text).toBe("合計");
    expect(ws.getCell(7, 2).value).toEqual({ formula: "SUM(B5:B6)", result: 3500 });
    expect(ws.getCell(7, 3).value).toEqual({ formula: "SUM(C5:C6)", result: 1.5 });
    expect(wb.getWorksheet("空的")!.getCell(5, 1).text).toBe("(沒有資料)");
  });

  it("表頭有篩選箭頭(每個欄位可以排序、篩選),範圍不含合計列;群組層級與粗體列寫進去", async () => {
    const wb = await load([{ ...spec, outline: [0, 1], boldRows: [0] }]);
    const ws = wb.getWorksheet("階段預算")!;
    expect(ws.autoFilter).toBe("A4:C6");
    expect([ws.getRow(5).outlineLevel, ws.getRow(6).outlineLevel]).toEqual([0, 1]);
    expect(ws.getRow(5).font?.bold).toBe(true);
    expect(ws.properties.outlineProperties?.summaryBelow).toBe(false);
    const off = await load([{ ...spec, autoFilter: false }]);
    expect(off.getWorksheet("階段預算")!.autoFilter).toBeFalsy();
  });

  it("有群組的表:sheetPr 裡 outlinePr 在 pageSetUpPr 前面(或根本沒有 pageSetUpPr)——順序反了 Excel 開檔會報「部分內容有問題」", async () => {
    const buffer = await buildBudgetWorkbook({
      boardName: "T",
      scopeLabel: "整個專案",
      exportedOn: "2026-12-21",
      sheets: [{ ...spec, outline: [0, 1], boldRows: [0] }, spec],
    });
    const zip = await JSZip.loadAsync(buffer);
    for (const name of ["xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
      const xml = await zip.file(name)!.async("string");
      const sheetPr = /<sheetPr>(.*?)<\/sheetPr>/.exec(xml)?.[1] ?? "";
      const outline = sheetPr.indexOf("<outlinePr");
      const fit = sheetPr.indexOf("<pageSetUpPr");
      if (outline >= 0 && fit >= 0) expect(outline).toBeLessThan(fit);
    }
    // 群組的那張表不用縮放成一頁寬;沒群組的照舊。
    const grouped = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    const plain = await zip.file("xl/worksheets/sheet2.xml")!.async("string");
    expect(grouped).not.toContain("pageSetUpPr");
    expect(plain).toContain("pageSetUpPr");
  });

  it("沒有任何表也不會壞(放一張說明用的空表)", async () => {
    const wb = await load([]);
    expect(wb.worksheets).toHaveLength(1);
  });
});

describe("各張表", () => {
  it("階段預算:類別用顯示名稱,剩餘等欄位照給的數字", () => {
    const s = budgetSheet([{ phase: "POC", category: "MATERIAL", budget: 100, nre: 20, actual: 30, committed: 5, remaining: 65 }], "POC");
    expect(s.rows).toEqual([["POC", "樣機製作", 100, 20, 30, 5, 65]]);
    expect(s.totals).toBe(true);
  });

  it("NRE 報價單:大項寫 A–E 與名稱、核准預算寫已進 / 未進、涵蓋整個專案的範圍", () => {
    const s = nreSheet(
      [
        { phaseId: null, category: "COMMISSIONED", description: "底盤開發", vendor: "工研院", startDate: "2026-08-03", endDate: "2026-11-30", basis: "", quantity: 1, unitPrice: 1500000, amount: 1500000, note: "", appliedAmount: 1500000, subItemName: "", subject: "6390-01 勞務費(申報扣繳)" },
        { phaseId: "p1", category: "PROTOTYPE", description: "ID設計", vendor: "", startDate: null, endDate: null, basis: "", quantity: null, unitPrice: null, amount: 200000, note: "", appliedAmount: null, subItemName: "物料", subject: "6360 材料費" },
      ],
      (id) => (id === "p1" ? "POC" : ""),
      "整個專案"
    );
    // 預設排序:階段先、涵蓋整個專案放最後。
    expect(s.rows[0].slice(0, 5)).toEqual(["POC", "A 樣機製作", "6360 材料費", "物料", "ID設計"]);
    expect(s.rows[0][11]).toBe("未進預算");
    expect(s.rows[1].slice(0, 7)).toEqual(["整個專案", "D 委外與認證", "6390-01 勞務費(申報扣繳)", null, "底盤開發", "工研院", "2026-08-03(週一) ~ 2026-11-30(週一)"]);
    expect(s.rows[1][11]).toBe("已進 1,500,000");
  });

  it("人力表(階段):起訖日期、天數、各單位人月、合計、看板現在的天數與差幾天;天數與差幾天不加總", async () => {
    const s = labourPhaseSheet(
      [
        { phaseName: "POC", startDate: "2026-07-01", endDate: "2026-12-28", byDiscipline: [{ discipline: "EE", personMonths: 2.89, amount: 433205 }, { discipline: "ME", personMonths: 1.1, amount: 100000 }], actualDays: 222, daysVariance: 41 },
        { phaseName: "EVT1", startDate: "2026-11-20", endDate: "2027-03-18", byDiscipline: [{ discipline: "EE", personMonths: 2.09, amount: 313735 }], actualDays: null, daysVariance: null },
      ],
      [{ code: "EE", label: "EE 電機" }, { code: "ME", label: "ME 機構" }],
      "整個專案"
    );
    expect(s.columns.map((c) => c.header)).toEqual(["階段", "開始日", "結束日", "天數", "EE 電機 人月", "ME 機構 人月", "合計人月", "合計金額", "看板現在的天數", "比人力表多(少)幾天"]);
    expect(s.rows[0]).toEqual(["POC", "2026-07-01", "2026-12-28", 181, 2.89, 1.1, 3.99, 533205, 222, 41]);
    expect(s.rows[1]).toEqual(["EVT1", "2026-11-20", "2027-03-18", 119, 2.09, null, 2.09, 313735, null, null]);
    expect(s.columns.filter((c) => c.noSum).map((c) => c.header)).toEqual(["天數", "看板現在的天數", "比人力表多(少)幾天"]);
    const wb = await load([s]);
    const ws = wb.getWorksheet("人力表-階段")!;
    expect(ws.getCell(7, 4).value).toBeNull(); // 天數那一欄的合計列是空的
    expect((ws.getCell(7, 7).value as ExcelJS.CellFormulaValue).result).toBe(6.08);
  });

  it("人力表(名額 × 月份):每個單位一列小計(粗體、群組上層),底下是它的名額;最後一列每月總人數", () => {
    const s = labourMatrixSheet({
      months: ["2026-07", "2026-08"],
      units: [{ code: "EE", label: "EE 電機" }, { code: "SW", label: "SW 軟體" }],
      slots: [
        { id: "a", discipline: "EE", label: "EE1", func: "EE DM", ownerName: "TBH", months: { "2026-07": 1, "2026-08": 0.5 } },
        { id: "b", discipline: "EE", label: "EE2", func: "", ownerName: "Alan", months: { "2026-08": 1 } },
      ],
      slotTotals: new Map([["a", { personMonths: 1.5, amount: 150 }], ["b", { personMonths: 1, amount: 100 }]]),
      unitTotals: new Map([["EE", { personMonths: 2.5, amount: 250 }]]),
      partial: false,
      scopeLabel: "整個專案",
    });
    expect(s.rows.map((r) => r.slice(0, 2))).toEqual([["EE 電機", "EE 電機 小計"], ["EE 電機", "EE1"], ["EE 電機", "EE2"], ["全部", "每月總人數"]]);
    expect(s.rows[0].slice(4)).toEqual([1, 1.5, 2.5, 250]);
    expect(s.rows[1].slice(2)).toEqual(["EE DM", "TBH", 1, 0.5, 1.5, 150]);
    expect(s.rows[3].slice(4)).toEqual([1, 1.5, 2.5, 250]);
    expect(s.outline).toEqual([0, 1, 1, 0]);
    expect(s.boldRows).toEqual([0, 3]);
  });

  it("人力表(名額 × 月份)單一階段只放它的月份,人月與金額照放進來的月份重算", () => {
    const s = labourMatrixSheet({
      months: ["2026-08"],
      units: [{ code: "EE", label: "EE 電機" }],
      slots: [{ id: "a", discipline: "EE", label: "EE1", func: "", ownerName: "", months: { "2026-07": 1, "2026-08": 0.5 } }],
      slotTotals: new Map([["a", { personMonths: 1.5, amount: 150 }]]),
      unitTotals: new Map([["EE", { personMonths: 1.5, amount: 150 }]]),
      partial: true,
      scopeLabel: "EVT",
    });
    expect(s.rows[1].slice(4)).toEqual([0.5, 0.5, 50]);
    expect(s.rows[0].slice(4)).toEqual([0.5, 0.5, 50]);
  });

  it("預設排序:階段照先後(POC → EVT → DVT → PVT),涵蓋整個專案放最後,同階段維持原本的順序", () => {
    const idx = new Map([["p1", 0], ["p2", 1], ["p3", 2]]);
    const lines = [{ id: "d", p: "p3" }, { id: "a", p: "p1" }, { id: "w", p: null }, { id: "c", p: "p2" }, { id: "b", p: "p1" }];
    expect(sortByPhase(lines, (l) => (l.p === null ? null : (idx.get(l.p) ?? null))).map((l) => l.id)).toEqual(["a", "b", "c", "d", "w"]);
  });

  it("NRE 報價單:階段先後 → 同階段內大項 A → E → 涵蓋整個專案最後", () => {
    const line = (description: string, phaseId: string | null, category: string) => ({ phaseId, category, description, vendor: "", startDate: null, endDate: null, basis: "", quantity: null, unitPrice: null, amount: 1, note: "", appliedAmount: null, subItemName: "", subject: "" });
    const s = nreSheet(
      [line("模具", "dvt", "TOOLING"), line("打樣", "poc", "PROTOTYPE"), line("認證", "dvt", "CERTIFICATION"), line("專案", null, "COMMISSIONED"), line("設備", "poc", "EQUIPMENT"), line("樣品2", "poc", "PROTOTYPE")],
      (id) => (id === "poc" ? "POC" : id === "dvt" ? "DVT" : ""),
      "整個專案",
      (id) => (id === "poc" ? 0 : id === "dvt" ? 3 : null)
    );
    expect(s.rows.map((r) => r[4])).toEqual(["打樣", "樣品2", "設備", "模具", "認證", "專案"]);
  });

  it("天數是含頭尾的", () => {
    expect(inclusiveDays("2026-07-01", "2026-07-01")).toBe(1);
    expect(inclusiveDays("2026-12-30", "2027-01-02")).toBe(4);
  });

  it("樣機計畫、人力規劃彙總", () => {
    const p = protoSheet([{ product: "M3", phaseId: "p1", unit: "EE", seq: 1, label: "M3 / POC / EE #1", items: [{ name: "測試" }, { name: "驗證" }] }], () => "POC", "整個專案");
    expect(p.rows).toEqual([["POC", "M3", "EE", 1, "M3 / POC / EE #1", "測試、驗證"]]);
    const l = labourPlanSheet(
      [{ itemName: "機構設計", cells: [{ discipline: "ME", personMonths: 3, amount: 300 }], personMonths: 3, amount: 300 }],
      [{ code: "EE", label: "EE 電機" }, { code: "ME", label: "ME 機構" }],
      "整個專案"
    );
    expect(l.columns.map((c) => c.header)).toEqual(["工作項", "EE 電機 人月", "EE 電機 金額", "ME 機構 人月", "ME 機構 金額", "合計人月", "合計金額"]);
    expect(l.rows).toEqual([["機構設計", null, null, 3, 300, 3, 300]]);
  });

  it("樣機 BOM:每份 BOM 先一列單台成本,再逐列(層級 = 縮排 + 1)", () => {
    const node = (over: Partial<BomNode>): BomNode =>
      ({ id: "a", parentId: null, name: "主板", vendor: "", partNumber: "P-1", qty: 2, unitPrice: 100, currency: "TWD", fxRate: 1, note: "", deliveryDate: "8", order: 1, depth: 0, children: [], unitCostTwd: 100, extendedTwd: 200, isAssembly: false, ...over }) as BomNode;
    const s = bomSheet([{ product: "M3", phaseName: "EVT", unitCostTwd: 200, nodes: [node({}), node({ id: "b", name: "電阻", depth: 1, extendedTwd: 10 })] }], "整個專案");
    expect(s.rows[0].slice(0, 4)).toEqual(["EVT", "M3", 0, "【單台成本】"]);
    expect(s.rows[0][10]).toBe(200);
    expect(s.rows[1].slice(2, 4)).toEqual([1, "主板"]);
    expect(s.rows[2].slice(2, 4)).toEqual([2, "電阻"]);
    expect(s.rows[1][11]).toBe("8 週");
  });
});
