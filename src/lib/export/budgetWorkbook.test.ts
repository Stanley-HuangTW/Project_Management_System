import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildBudgetWorkbook, sheetNameOf, type SheetSpec } from "./budgetWorkbook";
import { bomSheet, budgetSheet, labourPlanSheet, labourSheetSheet, nreSheet, protoSheet } from "./budgetExportSheets";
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
    expect(s.rows[0].slice(0, 7)).toEqual(["整個專案", "D 委外與認證", "6390-01 勞務費(申報扣繳)", null, "底盤開發", "工研院", "2026-08-03(週一) ~ 2026-11-30(週一)"]);
    expect(s.rows[0][11]).toBe("已進 1,500,000");
    expect(s.rows[1].slice(0, 5)).toEqual(["POC", "A 樣機製作", "6360 材料費", "物料", "ID設計"]);
    expect(s.rows[1][11]).toBe("未進預算");
  });

  it("人力表:只列有人月的單位;單位用顯示名稱", () => {
    const s = labourSheetSheet(
      [{ phaseName: "EVT", byDiscipline: [{ discipline: "EE", personMonths: 2.89, amount: 433205 }, { discipline: "SW", personMonths: 0, amount: 0 }] }],
      (c) => (c === "EE" ? "EE 電機" : c),
      "EVT"
    );
    expect(s.rows).toEqual([["EVT", "EE 電機", 2.89, 433205]]);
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
