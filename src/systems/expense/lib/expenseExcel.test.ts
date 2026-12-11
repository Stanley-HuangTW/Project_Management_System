import { describe, expect, it } from "vitest";
import { crossCheck, describeParsed, parseExpenseGrid, parseExpenseWorkbook, suggestLinesFromExcel, type Grid } from "./expenseExcel";

/** 照「出差旅費報支單」的版面排的格子(合併儲存格的每一格都重複標籤文字,跟 exceljs 讀出來的一樣)。 */
function travelSheet(over: { total?: number | null; lines?: [string, string, string, number | null, string, number | null][] } = {}): Grid {
  const lines = over.lines ?? [
    ["2026/11/18~11/19", "日支費", "午晚 400、早午 400", 800, "NTD", 800],
    ["2026-11-19T00:00:00.000Z", "汽車燃料", "加油", 810, "NTD", 810],
    ["2026/11/18~11/19", "住宿費用", "三人一晚", 7500, "NTD", 7500],
    ["2026-11-19T00:00:00.000Z", "交通費", "高鐵", 1045, "NTD", 1045],
  ];
  const total = over.total === undefined ? 10155 : over.total;
  const g: Grid = [
    [null, null, null, null, null, null],
    [null, "出差旅費報支單", "出差旅費報支單", "出差旅費報支單", "出差旅費報支單", "出差旅費報支單"],
    [],
    ["申請人", "申請人", "王小明", "申請日期", new Date(Date.UTC(2026, 10, 20)), new Date(Date.UTC(2026, 10, 20))],
    ["員工編號", "員工編號", "UR001", "部門/職稱", "專案管理部", "專案管理部"],
    ["出差目的地", "出差目的地", "台南六甲", "護照英文姓名", "Wang XiaoMing", "Wang XiaoMing"],
    ["出差期間", "出差期間", "自 2026 年 11 月 18 日起至 2026 年 11 月 19 日止，共 2 天", "自 2026 年 11 月 18 日起至 2026 年 11 月 19 日止，共 2 天"],
    [],
    ["＃", "日期", "項目", "說明", "金額", "幣別", "企業卡", "原幣金額(外幣)", "匯率(註)", "換算台幣金額"],
  ];
  lines.forEach((l, i) => g.push([i + 1, l[0], l[1], l[2], l[3], l[4], null, null, null, l[5]]));
  for (let i = lines.length + 1; i <= 8; i++) g.push([i]);
  g.push([null, "小計"]);
  g.push(["幣別", "台幣", "申請", 10155]);
  g.push([null, "總計金額(台幣)", null, null, null, null, null, total]);
  g.push([null, "應付金額(台幣)", null, null, null, null, null, 9000]);
  return g;
}

describe("parseExpenseGrid:出差旅費報支單", () => {
  it("讀出申請人、目的地、出差期間、明細與總計金額(台幣)", () => {
    const r = parseExpenseGrid(travelSheet());
    if ("error" in r) throw new Error(r.error);
    expect(r.kind).toBe("travel");
    expect(r.applicant).toBe("王小明");
    expect(r.employeeNo).toBe("UR001");
    expect(r.destination).toBe("台南六甲");
    expect(r.startDate).toBe("2026-11-18");
    expect(r.endDate).toBe("2026-11-19");
    expect(r.appliedDate).toBe("2026-11-20");
    expect(r.totalTwd).toBe(10155);
    expect(r.lines.map((l) => [l.item, l.amountTwd])).toEqual([["日支費", 800], ["汽車燃料", 810], ["住宿費用", 7500], ["交通費", 1045]]);
    expect(r.warnings).toEqual([]);
  });

  it("實際費用用「總計金額」,不是扣掉預借現金之後的「應付金額」", () => {
    const r = parseExpenseGrid(travelSheet());
    if ("error" in r) throw new Error(r.error);
    expect(r.totalTwd).toBe(10155);
    expect(r.totalTwd).not.toBe(9000);
  });

  it("總額沒算出來(檔案沒重新計算)就用明細加起來,並提醒", () => {
    const r = parseExpenseGrid(travelSheet({ total: null }));
    if ("error" in r) throw new Error(r.error);
    expect(r.totalTwd).toBe(10155);
    expect(r.warnings.join()).toContain("明細加起來");
  });

  it("總額跟明細對不上:提醒", () => {
    const r = parseExpenseGrid(travelSheet({ total: 9999 }));
    if ("error" in r) throw new Error(r.error);
    expect(r.totalTwd).toBe(9999);
    expect(r.warnings.join()).toContain("對不上");
  });

  it("外幣的明細沒有換算台幣:提醒,不算進明細", () => {
    const r = parseExpenseGrid(travelSheet({ lines: [["2026/11/18", "機票", "東京", 300, "USD", null], ["2026/11/18", "日支費", "", 800, "NTD", 800]], total: 800 }));
    if ("error" in r) throw new Error(r.error);
    expect(r.warnings.join()).toContain("外幣");
    expect(r.lines[0].amountTwd).toBeNull();
  });
});

describe("其他表單 / 讀不出來", () => {
  it("沒有明細表,只讀到「合計」的總額", () => {
    const grid: Grid = [["採購單"], ["廠商", "某某公司"], ["合計金額", null, 12345]];
    const r = parseExpenseGrid(grid);
    if ("error" in r) throw new Error(r.error);
    expect(r.kind).toBe("total");
    expect(r.totalTwd).toBe(12345);
    expect(r.lines).toEqual([]);
  });

  it("找不到任何金額:回錯誤,不猜", () => {
    const r = parseExpenseGrid([["隨便", "一些字"], ["沒有金額", "這裡"]]);
    expect("error" in r).toBe(true);
  });

  it("整本活頁簿:第一張讀不到就換下一張", () => {
    const r = parseExpenseWorkbook([{ name: "封面", grid: [["封面"]] }, { name: "報支單", grid: travelSheet() }]);
    if ("error" in r) throw new Error(r.error);
    expect(r.totalTwd).toBe(10155);
    expect("error" in parseExpenseWorkbook([{ name: "a", grid: [["x"]] }])).toBe(true);
  });
});

describe("describeParsed / crossCheck", () => {
  const parsed = (() => {
    const r = parseExpenseGrid(travelSheet());
    if ("error" in r) throw new Error(r.error);
    return r;
  })();

  it("說明列出來源、地點、期間與各項明細", () => {
    const t = describeParsed(parsed);
    expect(t).toContain("ERP 報支單匯入");
    expect(t).toContain("台南六甲");
    expect(t).toContain("2026-11-18~2026-11-19");
    expect(t).toContain("日支費 800");
  });

  it("跟申請對照:期間有重疊、地點對得上就沒有提醒", () => {
    expect(crossCheck(parsed, { type: "TRAVEL", startDate: "2026-11-18", endDate: "2026-11-20", destination: "台南" })).toEqual([]);
  });

  it("期間沒重疊或地點不同:提醒(不擋)", () => {
    const w = crossCheck(parsed, { type: "TRAVEL", startDate: "2026-12-01", endDate: "2026-12-03", destination: "高雄" });
    expect(w.length).toBe(2);
    expect(crossCheck(parsed, { type: "PROTO", startDate: null, endDate: null, destination: null })).toEqual([]);
  });
});

describe("suggestLinesFromExcel", () => {
  const subjects = ["交通", "住宿", "伙食", "加油", "其他"];
  it("項目名稱跟科目有重疊就對上,對不上歸其他,同科目合併", () => {
    const parsed = parseExpenseGrid(travelSheet());
    if ("error" in parsed) throw new Error(parsed.error);
    expect(suggestLinesFromExcel(parsed, subjects)).toEqual([
      { subject: "其他", amount: 1610 },
      { subject: "住宿", amount: 7500 },
      { subject: "交通", amount: 1045 },
    ]);
  });
  it("科目有會計代碼:忽略代碼比名稱;國內 / 國外分不出來的歸其他", () => {
    const coded = ["6313-02 國外旅費-住宿費", "6313-07 國內旅費-住宿費", "6313-03 國外旅費-日支費", "6320 交際費"];
    const parsed = { totalTwd: 3000, lines: [
      { date: "", item: "住宿費用", description: "", amountTwd: 1000 },
      { date: "", item: "交際費", description: "", amountTwd: 500 },
      { date: "", item: "日支費", description: "", amountTwd: 1500 },
    ] };
    expect(suggestLinesFromExcel(parsed, coded)).toEqual([
      { subject: "其他", amount: 1000 },
      { subject: "6320 交際費", amount: 500 },
      { subject: "6313-03 國外旅費-日支費", amount: 1500 },
    ]);
  });
  it("明細加起來跟總額對不上:整筆總額放一列其他", () => {
    expect(suggestLinesFromExcel({ totalTwd: 5000, lines: [{ date: "", item: "交通費", description: "", amountTwd: 100 }] }, subjects)).toEqual([{ subject: "其他", amount: 5000 }]);
    expect(suggestLinesFromExcel({ totalTwd: 5000, lines: [] }, subjects)).toEqual([{ subject: "其他", amount: 5000 }]);
  });
});
