import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { NRE_CATEGORIES, resolveNreAmount } from "@/lib/nre";
import { NRE_SHEET_NAME, buildNreWorkbook, parseNreWorkbook, type NreWorkbookLine } from "./nreWorkbook";

const line = (overrides: Partial<NreWorkbookLine> = {}): NreWorkbookLine => ({
  category: "TOOLING",
  startDate: null,
  endDate: null,
  scope: "",
  description: "外殼塑膠射出鋼模",
  basis: "",
  vendor: "",
  quantity: null,
  unitPrice: null,
  amount: 550000,
  note: "",
  ...overrides,
});

async function build(lines: NreWorkbookLine[]) {
  const buffer = await buildNreWorkbook({ boardName: "示範專案 M-100", phaseName: "POC", exportedOn: "2026-10-08", lines });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb.getWorksheet(NRE_SHEET_NAME)!;
}

/** 標題兩列(合併儲存格)以下,每一列第 1 欄與第 2 欄的文字,方便看出版面順序。 */
function outline(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= 3) return;
    const a = String(row.getCell(1).text ?? "");
    const b = String(row.getCell(2).text ?? "");
    if (a || b) out.push(`${a}|${b}`);
  });
  return out;
}

describe("buildNreWorkbook", () => {
  const sample: NreWorkbookLine[] = [
    line({ category: "LABOUR", description: "機構 / 電路設計", basis: "3 位工程師 × 3 個月", vendor: "弘泰工程", quantity: 500, unitPrice: 800, amount: 400000, note: "依專案複雜度調整" }),
    line({ category: "TOOLING", description: "外殼塑膠射出鋼模", amount: 550000 }),
    line({ category: "TOOLING", description: "組裝治具與電測夾具", quantity: 2, unitPrice: 30000, amount: 60000 }),
    line({ category: "CERTIFICATION", description: "法規安規認證(CE / FCC)", amount: 140000 }),
  ];

  it("標題、匯出日期與幣別說明", async () => {
    const ws = await build(sample);
    expect(ws.getCell(1, 1).text).toBe("示範專案 M-100 POC NRE 報價單");
    expect(ws.getCell(2, 1).text).toContain("2026-10-08");
    expect(ws.getCell(2, 1).text).toContain("新台幣");
  });

  it("每一類一個區塊:表頭、明細、小計;最後是總計;沒有項目的類別整塊省略", async () => {
    const ws = await build(sample);
    expect(outline(ws)).toEqual([
      "研發人力工時|細項說明",
      "|機構 / 電路設計",
      "小計|",
      "模具與治具|細項說明",
      "|外殼塑膠射出鋼模",
      "|組裝治具與電測夾具",
      "小計|",
      "委外認證|細項說明",
      "|法規安規認證(CE / FCC)",
      "小計|",
      "NRE 總計|",
    ]);
    expect(outline(ws).some((l) => l.startsWith("打樣與樣品"))).toBe(false);
  });

  it("研發人力的表頭是外部單位 / 人員、工時、時薪", async () => {
    const ws = await build(sample);
    // 區塊表頭在第 4 列。
    const header = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => ws.getCell(4, c).text);
    expect(header).toEqual(["研發人力工時", "細項說明", "估算基礎", "外部單位 / 人員", "工時(小時)", "時薪(元)", "金額(元)", "備註"]);
  });

  it("數量 × 單價的金額是公式(附算好的值);直接填的金額就是數字", async () => {
    const ws = await build(sample);
    const labour = ws.getCell(5, 7).value as ExcelJS.CellFormulaValue;
    expect(labour.formula).toBe("ROUND(E5*F5,0)");
    expect(labour.result).toBe(400000);
    expect(ws.getCell(5, 5).value).toBe(500);
    expect(ws.getCell(5, 6).value).toBe(800);
    expect(ws.getCell(5, 3).text).toBe("3 位工程師 × 3 個月");
    expect(ws.getCell(5, 4).text).toBe("弘泰工程");
    expect(ws.getCell(5, 8).text).toBe("依專案複雜度調整");
    // 模具那兩列:第一列直接填的金額(7 欄是數字),第二列是 2 × 30,000 的公式。
    expect(typeof ws.getCell(9, 7).value).toBe("number");
    expect((ws.getCell(10, 7).value as ExcelJS.CellFormulaValue).result).toBe(60000);
  });

  it("每類小計與總計是公式,結果對得上(你貼的範例的算法)", async () => {
    const ws = await build(sample);
    const subtotalOf = (row: number) => ws.getCell(row, 7).value as ExcelJS.CellFormulaValue;
    expect(subtotalOf(6).result).toBe(400000);
    expect(subtotalOf(6).formula).toBe("SUM(G5:G5)");
    expect(subtotalOf(11).result).toBe(610000);
    expect(subtotalOf(11).formula).toBe("SUM(G9:G10)");
    let total: ExcelJS.CellFormulaValue | undefined;
    ws.eachRow((row) => {
      if (row.getCell(1).text === "NRE 總計") total = row.getCell(7).value as ExcelJS.CellFormulaValue;
    });
    expect(total?.result).toBe(1150000);
    expect(total?.formula).toMatch(/^SUM\(G6,G11,G\d+\)$/);
  });

  it("委託開發:排在研發人力之後,表頭是委託項目 / 委託單位,多開始日、結束日、範圍三欄", async () => {
    const ws = await build([
      line({ category: "LABOUR", description: "設計", amount: 1000 }),
      line({ category: "COMMISSIONED", description: "主控板硬體設計", vendor: "弘泰工程", startDate: "2026-10-01", endDate: "2026-12-31", scope: "POC", amount: 300000, note: "分三期付款" }),
      line({ category: "COMMISSIONED", description: "韌體開發", vendor: "宏碁", quantity: 2, unitPrice: 50000, amount: 100000, scope: "整個專案", startDate: "2026-09-01", endDate: "2027-03-31" }),
    ]);
    expect(outline(ws).slice(0, 8)).toEqual([
      "研發人力工時|細項說明",
      "|設計",
      "小計|",
      "委外設計|委託項目",
      "|主控板硬體設計",
      "|韌體開發",
      "小計|",
      "NRE 總計|",
    ]);
    // 委託開發的表頭在第 8 列(研發人力的區塊 4–6 列,空一列)。
    const header = Array.from({ length: 11 }, (_, i) => ws.getCell(8, i + 1).text);
    expect(header).toEqual(["委外設計", "委託項目", "估算基礎", "委託單位", "數量", "單價(元)", "金額(元)", "備註", "開始日", "結束日", "範圍"]);
    expect([4, 8, 9, 10, 11].map((c) => ws.getCell(9, c).text)).toEqual(["弘泰工程", "分三期付款", "2026-10-01", "2026-12-31", "POC"]);
    expect([9, 10, 11].map((c) => ws.getCell(10, c).text)).toEqual(["2026-09-01", "2027-03-31", "整個專案"]);
    expect((ws.getCell(10, 7).value as ExcelJS.CellFormulaValue).formula).toBe("ROUND(E10*F10,0)");
  });

  it("沒有委外設計 / 委外認證時不多那三欄(標題合併 8 欄)", async () => {
    const ws = await build(sample.filter((l) => l.category !== "CERTIFICATION"));
    // 一般的區塊 8 欄 + 子項、會計科目 2 欄 = 10 欄,沒有開始日、結束日、範圍。
    const tooling = Array.from({ length: 10 }, (_, i) => ws.getCell(8, i + 1).text);
    expect(tooling).toEqual(["模具與治具", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註", "子項", "會計科目"]);
    expect(ws.getCell(1, 10).isMerged).toBe(true);
    expect(ws.getCell(1, 11).isMerged).toBe(false);
  });

  it("沒有任何項目:只有標題與總計 0,不會壞掉", async () => {
    const ws = await build([]);
    expect(outline(ws).some((l) => l.startsWith("NRE 總計"))).toBe(true);
    let total: ExcelJS.CellValue = null;
    ws.eachRow((row) => {
      if (row.getCell(1).text === "NRE 總計") total = row.getCell(7).value;
    });
    expect(total).toBe(0);
  });

  it("數量是 0 或單價缺一個時,金額就是填的數字,不寫公式", async () => {
    const ws = await build([
      line({ description: "數量 0", quantity: 0, unitPrice: 30000, amount: 1234 }),
      line({ description: "沒單價", quantity: 2, unitPrice: null, amount: 5678 }),
    ]);
    expect(ws.getCell(5, 7).value).toBe(1234);
    expect(ws.getCell(6, 7).value).toBe(5678);
  });
});

/** 手動做一份報價單 Excel:每一列是一個陣列,直接放進工作表。 */
async function handMade(rows: (string | number | Date | null | { formula: string; result: number })[][], sheetName = "隨便取的名字") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  rows.forEach((values) => ws.addRow(values as ExcelJS.CellValue[]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("parseNreWorkbook(匯入)", () => {
  const sample: NreWorkbookLine[] = [
    line({ category: "LABOUR", description: "機構 / 電路設計", basis: "3 位工程師 × 3 個月", vendor: "弘泰工程", quantity: 500, unitPrice: 800, amount: 400000, note: "依專案複雜度調整" }),
    line({ category: "TOOLING", description: "外殼塑膠射出鋼模", amount: 550000 }),
    line({ category: "TOOLING", description: "組裝治具與電測夾具", quantity: 2, unitPrice: 30000, amount: 60000 }),
    line({ category: "PROTOTYPE", description: "PCB 快速打樣", vendor: "嘉隆", amount: 30000, note: "5 片" }),
    line({ category: "CERTIFICATION", description: "法規安規認證(CE / FCC)", basis: "專案打包", amount: 140000 }),
  ];

  it("匯出再匯入拿回同一份(往返):每一列的類別、說明、廠商、數量、單價、金額、備註都一樣", async () => {
    const buffer = await buildNreWorkbook({ boardName: "示範專案", phaseName: "POC", exportedOn: "2026-10-08", lines: sample });
    const parsed = await parseNreWorkbook(buffer);
    expect(parsed.error).toBeUndefined();
    expect(parsed.warnings).toEqual([]);
    // 匯出的區塊照 NRE_CATEGORIES 的先後排,所以讀回來的順序也是這個。
    const order = (l: NreWorkbookLine) => NRE_CATEGORIES.indexOf(l.category);
    // 研發人力工時沒有子項與會計科目;其他類別讀回來是空字串(檔案有這兩欄、那一格空白)。
    expect(parsed.lines.map(({ row, ...rest }) => { void row; return rest; })).toEqual(
      [...sample].sort((a, b) => order(a) - order(b)).map((l) => (l.category === "LABOUR" ? l : { ...l, subItemName: "", subject: "" }))
    );
  });

  it("數量與單價都有就以相乘為準;只有金額就讀金額(公式讀算好的值)", async () => {
    const buffer = await handMade([
      ["標題"],
      [],
      ["模具與治具", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註"],
      [null, "A", null, null, 2, 30000, { formula: "E4*F4", result: 1 }, null],
      [null, "B", null, null, null, null, { formula: "100+200", result: 300 }, null],
      [null, "C", null, null, null, null, "1,250", null],
    ]);
    const parsed = await parseNreWorkbook(buffer);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.lines.map((l) => [l.description, resolveNreAmount(l)])).toEqual([["A", 60000], ["B", 300], ["C", 1250]]);
  });

  it("欄位照表頭的文字找:順序換了、研發人力用工時與時薪都讀得到", async () => {
    const buffer = await handMade([
      ["研發人力工時", "備註", "金額(元)", "時薪(元)", "工時(小時)", "外部單位 / 人員", "估算基礎", "細項說明"],
      [null, "加急", 400000, 800, 500, "弘泰工程", "3 人 × 3 個月", "設計"],
    ]);
    const [l] = (await parseNreWorkbook(buffer)).lines;
    expect(l).toMatchObject({ category: "LABOUR", description: "設計", basis: "3 人 × 3 個月", vendor: "弘泰工程", quantity: 500, unitPrice: 800, amount: 400000, note: "加急" });
  });

  it("工作表名稱不是「NRE 報價單」就讀第一張", async () => {
    const buffer = await handMade([["驗證與認證", "細項說明", "估算基礎", "實驗室 / 代辦", "數量", "單價(元)", "金額(元)", "備註"], [null, "環境測試", null, null, null, null, 50000, null]], "Sheet1");
    expect((await parseNreWorkbook(buffer)).lines.map((l) => l.description)).toEqual(["環境測試"]);
  });

  it("小計、總計之後的列、區塊之外的列不讀", async () => {
    const buffer = await handMade([
      ["標題列"],
      [null, "表頭之前的雜訊", null, null, null, null, 999, null],
      ["打樣與樣品", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註"],
      [null, "PCB", null, null, null, null, 100, null],
      ["小計", null, null, null, null, null, 100, null],
      [null, "小計之後的雜訊", null, null, null, null, 5, null],
      ["NRE 總計", null, null, null, null, null, 100, null],
    ]);
    expect((await parseNreWorkbook(buffer)).lines.map((l) => l.description)).toEqual(["PCB"]);
  });

  it("有問題的列整列略過並說明原因,其他列照讀", async () => {
    const buffer = await handMade([
      ["模具與治具", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註"],
      [null, "好的一列", null, null, null, null, 100, null],
      [null, null, "只有估算基礎", null, null, null, 50, null],
      [null, "數量壞掉", null, null, "abc", 10, null, null],
      [null, "負數金額", null, null, null, null, -5, null],
      [null, "字".repeat(201), null, null, null, null, 1, null],
      [],
    ]);
    const parsed = await parseNreWorkbook(buffer);
    expect(parsed.lines.map((l) => l.description)).toEqual(["好的一列"]);
    expect(parsed.warnings).toHaveLength(4);
    expect(parsed.warnings[0]).toContain("第 3 列沒有細項說明");
    expect(parsed.warnings[1]).toContain("「數量壞掉」的數量不是數字");
    expect(parsed.warnings[2]).toContain("金額必須是 0 或正數");
    expect(parsed.warnings[3]).toContain("太長");
  });

  describe("委託開發", () => {
    const header = ["委託開發", "委託項目", "估算基礎", "委託單位", "數量", "單價(元)", "金額(元)", "備註", "開始日", "結束日", "範圍"];

    it("匯出再匯入拿回同一份:委託單位、委託項目、時間範圍、範圍都在", async () => {
      const commissioned: NreWorkbookLine[] = [
        line({ category: "TOOLING", description: "鋼模", amount: 550000 }),
        line({ category: "COMMISSIONED", description: "主控板硬體設計", vendor: "弘泰工程", startDate: "2026-10-01", endDate: "2026-12-31", scope: "POC", amount: 300000, note: "分三期付款" }),
        line({ category: "COMMISSIONED", description: "韌體開發", vendor: "宏碁", quantity: 2, unitPrice: 50000, amount: 100000, scope: "整個專案", startDate: "2026-09-01", endDate: "2027-03-31" }),
        line({ category: "COMMISSIONED", description: "沒填時間範圍", amount: 5, scope: "POC" }),
      ];
      const buffer = await buildNreWorkbook({ boardName: "示範專案", phaseName: "POC", exportedOn: "2026-10-08", lines: commissioned });
      const parsed = await parseNreWorkbook(buffer);
      expect(parsed.error).toBeUndefined();
      expect(parsed.warnings).toEqual([]);
      expect(parsed.lines.map(({ row, ...rest }) => { void row; return rest; })).toEqual(commissioned.map((l) => ({ ...l, subItemName: "", subject: "" })));
    });

    it("匯出的子項、會計科目寫在 12、13 欄(有委外時往後挪),讀回來一樣;舊版沒有這兩欄的檔案讀回來是 undefined(不動已選的)", async () => {
      const withSub: NreWorkbookLine[] = [
        line({ category: "EQUIPMENT", description: "示波器", amount: 90000, subItemName: "RD 測試用設備", subject: "1681 研發測試用設備成本" }),
        line({ category: "CERTIFICATION", description: "CE 認證", amount: 140000, scope: "整個專案", startDate: "2026-10-01", endDate: "2026-12-31", subItemName: "委外認證費用", subject: "委外認證費用" }),
        line({ category: "LABOUR", description: "設計", amount: 10 }),
      ];
      const buffer = await buildNreWorkbook({ boardName: "示範專案", phaseName: "POC", exportedOn: "2026-10-08", lines: withSub });
      const ws = new ExcelJS.Workbook();
      await ws.xlsx.load(buffer as unknown as ArrayBuffer);
      const sheet = ws.getWorksheet(NRE_SHEET_NAME)!;
      const rows: string[] = [];
      sheet.eachRow((row) => {
        if (row.getCell(2).text === "示波器" || row.getCell(2).text === "CE 認證") rows.push(`${row.getCell(2).text}|${row.getCell(12).text}|${row.getCell(13).text}`);
      });
      expect(rows).toEqual(["示波器|RD 測試用設備|1681 研發測試用設備成本", "CE 認證|委外認證費用|委外認證費用"]);
      const parsed = await parseNreWorkbook(buffer);
      expect(parsed.warnings).toEqual([]);
      expect(parsed.lines.map((l) => [l.description, l.subItemName, l.subject])).toEqual([
        ["設計", undefined, undefined],
        ["示波器", "RD 測試用設備", "1681 研發測試用設備成本"],
        ["CE 認證", "委外認證費用", "委外認證費用"],
      ]);

      const legacy = await handMade([
        ["標題"],
        [],
        ["模具與治具", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註"],
        [null, "鋼模", null, null, null, null, 100, null],
      ]);
      const old = await parseNreWorkbook(legacy);
      expect(old.lines.map((l) => [l.subItemName, l.subject])).toEqual([[undefined, undefined]]);
    });

    it("日期可以寫文字(2026/10/8)或真正的 Excel 日期;壞掉的日期整列略過", async () => {
      const buffer = await handMade([
        header,
        [null, "文字日期", null, "甲", null, null, 100, null, "2026/10/8", "2026-12-31", "整個專案"],
        [null, "Excel 日期", null, "乙", null, null, 200, null, new Date(Date.UTC(2026, 9, 1)), new Date(Date.UTC(2026, 11, 31)), "POC"],
        [null, "壞日期", null, "丙", null, null, 300, null, "下個月", "2026-12-31", null],
        [null, "只填開始", null, "丁", null, null, 400, null, "2026-10-01", null, null],
        [null, "倒著填", null, "戊", null, null, 500, null, "2026-12-31", "2026-10-01", null],
      ]);
      const parsed = await parseNreWorkbook(buffer);
      expect(parsed.lines.map((l) => [l.description, l.startDate, l.endDate, l.scope])).toEqual([
        ["文字日期", "2026-10-08", "2026-12-31", "整個專案"],
        ["Excel 日期", "2026-10-01", "2026-12-31", "POC"],
      ]);
      expect(parsed.warnings).toHaveLength(3);
      expect(parsed.warnings[0]).toContain("「壞日期」的開始日不是日期");
      expect(parsed.warnings[1]).toContain("起訖");
      expect(parsed.warnings[2]).toContain("不能早於");
    });

    it("沒有開始日 / 結束日 / 範圍欄的委託開發也讀得進來(全部當作沒填)", async () => {
      const buffer = await handMade([
        ["委託開發", "委託項目", "估算基礎", "委託單位", "數量", "單價(元)", "金額(元)", "備註"],
        [null, "只有基本欄位", null, "甲", null, null, 100, null],
      ]);
      const [l] = (await parseNreWorkbook(buffer)).lines;
      expect(l).toMatchObject({ category: "COMMISSIONED", description: "只有基本欄位", vendor: "甲", startDate: null, endDate: null, scope: "" });
    });

    it("別的類別就算有開始日那幾欄也不讀", async () => {
      const buffer = await handMade([
        ["模具與治具", "細項說明", "估算基礎", "廠商", "數量", "單價(元)", "金額(元)", "備註", "開始日", "結束日", "範圍"],
        [null, "鋼模", null, null, null, null, 100, null, "2026-10-01", "2026-12-31", "整個專案"],
      ]);
      const [l] = (await parseNreWorkbook(buffer)).lines;
      expect(l).toMatchObject({ category: "TOOLING", startDate: null, endDate: null, scope: "" });
    });

    it("沒有委託項目的列:說明是缺「委託項目」", async () => {
      const buffer = await handMade([header, [null, null, null, "甲", null, null, 100, null, null, null, null]]);
      expect((await parseNreWorkbook(buffer)).warnings[0]).toContain("沒有委託項目");
    });
  });

  it("不是 xlsx 的檔案:回錯誤,不會丟例外", async () => {
    const parsed = await parseNreWorkbook(Buffer.from("這不是 Excel"));
    expect(parsed.error).toContain("不是有效的 Excel");
    expect(parsed.lines).toEqual([]);
  });

  it("一個類別都認不出來(表頭不對):沒有任何列,不報錯", async () => {
    const parsed = await parseNreWorkbook(await handMade([["隨便", "亂寫"], [1, 2]]));
    expect(parsed.lines).toEqual([]);
    expect(parsed.error).toBeUndefined();
  });
});
