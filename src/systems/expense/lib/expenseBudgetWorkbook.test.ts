import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildExpenseBudgetWorkbook, stepStatusText, type ExpenseBudgetWorkbookInput } from "./expenseBudgetWorkbook";

const input: ExpenseBudgetWorkbookInput = {
  numberLabel: "EB-0007",
  boardName: "DEMO 巡檢機器人",
  applicantName: "吳PMD",
  status: "PENDING",
  note: "EVT 階段預算\n第二行",
  submittedAt: "2026-12-17T08:30:00.000Z",
  exportedOn: "2026-12-17",
  lines: [
    { source: "NRE", nreLineId: "n1", phaseId: "ph1", phaseName: "EVT1", label: "A 樣機製作", description: "PCB 打樣", vendor: "甲廠", amount: 100000, previous: 0, subItemName: "PCB 製作", subject: "6360 材料費" },
    { source: "LABOUR", nreLineId: null, phaseId: "ph1", phaseName: "EVT1", label: "F 研發人力工時", description: "研發人力", vendor: null, amount: 1200000, previous: 1000000, details: [{ label: "SW", personMonths: 6, amount: 700000 }, { label: "EE", personMonths: 5, amount: 500000 }] },
    { source: "NRE", nreLineId: "n3", phaseId: "ph2", phaseName: "EVT2", label: "D 委外與認證", description: "CE 認證", vendor: null, amount: 300000, previous: 0 },
  ],
  steps: [
    { order: 1, label: "PMD", kindLabel: "專案角色", approverNames: ["吳PMD"], decision: "APPROVED", decidedByName: "吳PMD", decidedAt: "2026-12-17T09:00:00.000Z", comment: "" },
    { order: 2, label: "總經理", kindLabel: "指定人員", approverNames: ["陳總經理"], decision: null, decidedByName: null, decidedAt: null, comment: "" },
  ],
};

async function load() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildExpenseBudgetWorkbook(input)) as unknown as ArrayBuffer);
  return wb.worksheets[0];
}
const texts = (ws: ExcelJS.Worksheet) => {
  const out: string[] = [];
  ws.eachRow((row) => row.eachCell((c) => out.push(String(typeof c.value === "object" && c.value && "result" in c.value ? (c.value as { result: unknown }).result : c.value))));
  return out;
};

describe("預算申請單匯出 Excel", () => {
  it("簽核歷程:每一步的時間、誰、備註,重新送出的列出改了什麼;沒有歷程就不印這一段", async () => {
    const event = { id: "e", stepLabel: "", viaName: null, note: "", changes: null, at: "2026-12-17T09:00:00.000Z" };
    const history = [
      { ...event, action: "RETURN_APPLICANT" as const, title: "PMD 退回申請人", actorName: "吳PMD", note: "金額太高" },
      { ...event, action: "SUBMIT" as const, title: "修改後重新送出", actorName: "陳PL", changes: ["合計:500,000 → 400,000 元"] },
    ];
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildExpenseBudgetWorkbook({ ...input, history })) as unknown as ArrayBuffer);
    const all = texts(wb.worksheets[0]);
    expect(all).toContain("簽核歷程");
    expect(all).toContain("2026-12-17 17:00");
    expect(all).toContain("PMD 退回申請人 · 吳PMD\n備註:金額太高");
    expect(all).toContain("修改後重新送出 · 陳PL\n・合計:500,000 → 400,000 元");
    expect(texts(await load())).not.toContain("簽核歷程");
  });

  it("追加列:標「追加」,寫原因與原核准 → 追加後", async () => {
    const wb = new ExcelJS.Workbook();
    const line = { source: "ADDITION" as const, nreLineId: null, phaseId: "ph1", phaseName: "EVT1", label: "I03 模具與治具", description: "滑塊追加加工", vendor: null, amount: 80000, previous: 0, category: "TOOLING" as const, reason: "模具廠追加", cellBefore: 520000 };
    await wb.xlsx.load((await buildExpenseBudgetWorkbook({ ...input, lines: [line] })) as unknown as ArrayBuffer);
    const all = texts(wb.worksheets[0]);
    expect(all).toContain("追加");
    expect(all).toContain("滑塊追加加工\n原因:模具廠追加\n原核准 520,000 → 追加後 600,000");
    expect(all.some((t) => t.includes("「追加」列的金額是要增加的部分"))).toBe(true);
  });

  it("一個工作表、橫向 A4 一頁寬;上面有單號、專案、申請人、狀態與說明", async () => {
    const ws = await load();
    expect(ws.pageSetup).toMatchObject({ orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1 });
    const all = texts(ws);
    expect(all).toContain("專案預算申請單 EB-0007");
    expect(all).toContain("DEMO 巡檢機器人");
    expect(all).toContain("吳PMD");
    expect(all).toContain("簽核中");
    expect(all.some((t) => t.includes("EVT 階段預算"))).toBe(true);
  });

  it("左上方放公司 LOGO(一張圖片),標題在 A1 往右縮排", async () => {
    const ws = await load();
    expect(ws.getImages()).toHaveLength(1);
    expect(ws.getCell(1, 1).alignment?.indent).toBeGreaterThan(0);
    expect(ws.getCell(1, 1).value).toBe("專案預算申請單 EB-0007");
  });

  it("明細帶階段、子項與會計科目、人力各單位人月;人力明細不重複加總,合計等於各列金額加總", async () => {
    const ws = await load();
    const all = texts(ws);
    expect(all).toContain("EVT1");
    expect(all).toContain("EVT2");
    expect(all.some((t) => t.includes("PCB 製作 · 6360 材料費"))).toBe(true);
    expect(all.some((t) => t.includes("SW") && t.includes("6 人月"))).toBe(true);
    let totalRow: ExcelJS.Row | undefined;
    ws.eachRow((row) => {
      if (String(row.getCell(1).value ?? "").startsWith("合計")) totalRow = row;
    });
    expect(totalRow).toBeDefined();
    const v = (c: number) => (totalRow!.getCell(c).value as { result: number }).result;
    expect(v(4)).toBe(1600000);
    expect(v(5)).toBe(1000000);
    expect(v(6)).toBe(600000);
  });

  it("簽核欄每一關一列,有簽核人、系統上的狀態,簽名與日期欄留白", async () => {
    const ws = await load();
    const all = texts(ws);
    expect(all).toContain("1. PMD");
    expect(all.some((t) => t.includes("陳總經理") && t.includes("等 陳總經理"))).toBe(true);
    expect(all.some((t) => t.includes("吳PMD 核准"))).toBe(true);
    expect(all).toContain("簽名");
    expect(all).toContain("日期");
  });

  it("代理人代簽:狀態文字標註代理人", () => {
    expect(stepStatusText({ decision: "APPROVED", decidedByName: "陳總", viaName: "王代理", decidedAt: "2026-12-17T09:00:00.000Z", approverNames: ["陳總"] })).toBe("陳總(代理人 王代理 代簽) 核准 2026-12-17 17:00");
  });
  it("stepStatusText", () => {
    expect(stepStatusText({ decision: null, decidedByName: null, decidedAt: null, approverNames: ["A", "B"] })).toBe("等 A、B");
    expect(stepStatusText({ decision: "REJECTED", decidedByName: "A", decidedAt: "2026-12-17T18:30:00.000Z", approverNames: ["A"] })).toBe("A 退回 2026-12-18 02:30");
  });
});
