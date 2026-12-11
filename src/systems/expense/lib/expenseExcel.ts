/**
 * 讀 ERP / 報支單匯出的 Excel,把實際費用填進核銷。純函式:吃一張「格子表」(列 × 欄的值),不碰檔案與資料庫。
 *
 * 認得的格式:
 *   - 「出差旅費報支單」:申請人、員工編號、出差目的地、出差期間(「自 2026 年 11 月 18 日起至 2026 年 11 月 19 日止」)、
 *     明細表(日期 / 項目 / 說明 / 金額 / 幣別 / 換算台幣金額)、「總計金額(台幣)」。實際費用 = 總計金額(台幣)。
 *   - 其他表單:找「總計金額(台幣)/ 總計金額 / 合計 / Total…」那一格右邊(或下面)的數字當總額,明細讀不出來。
 * 都讀不出金額就回錯誤,請申請人手動填。不要猜:金額是要記進預算的。
 */

export type GridCell = string | number | Date | null;
export type Grid = GridCell[][];

export type ParsedExpenseLine = { date: string; item: string; description: string; amountTwd: number | null };

export type ParsedExpenseExcel = {
  /** "travel" = 認得的出差旅費報支單;"total" = 只讀到一個總額。 */
  kind: "travel" | "total";
  applicant: string | null;
  employeeNo: string | null;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  appliedDate: string | null;
  /** 實際費用(台幣,元,四捨五入成整數)。 */
  totalTwd: number;
  lines: ParsedExpenseLine[];
  /** 讀的時候發現的疑點(總額跟明細加起來對不上、外幣沒換算…),給畫面提醒申請人檢查。 */
  warnings: string[];
};

const norm = (v: GridCell): string => (v === null || v === undefined ? "" : v instanceof Date ? "" : String(v)).replace(/[\s　:：]/g, "");
const text = (v: GridCell): string => (v === null || v === undefined ? "" : v instanceof Date ? "" : String(v).replace(/\s+/g, " ").trim());
const num = (v: GridCell): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,\s]/g, ""));
    return v.trim() !== "" && Number.isFinite(n) ? n : null;
  }
  return null;
};

const pad = (n: number) => String(n).padStart(2, "0");
function isoOf(v: GridCell): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "string") {
    const m = v.match(/(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})/);
    if (m) return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  }
  return null;
}

type Pos = { r: number; c: number };

function findCell(grid: Grid, match: (normalized: string) => boolean): Pos | null {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < (grid[r]?.length ?? 0); c++) {
      if (match(norm(grid[r][c]))) return { r, c };
    }
  }
  return null;
}

/** 標籤右邊第一個有內容、而且不是標籤自己(合併儲存格會重複標籤文字)的格子。 */
function valueRightOf(grid: Grid, pos: Pos): GridCell {
  const label = norm(grid[pos.r][pos.c]);
  const row = grid[pos.r] ?? [];
  for (let c = pos.c + 1; c < row.length; c++) {
    const cell = row[c];
    if (cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === "")) continue;
    if (norm(cell) === label) continue;
    return cell;
  }
  return null;
}

function numberRightOf(grid: Grid, pos: Pos): number | null {
  const row = grid[pos.r] ?? [];
  for (let c = pos.c + 1; c < row.length; c++) {
    const n = num(row[c]);
    if (n !== null) return n;
  }
  return null;
}

const TOTAL_LABELS = ["總計金額(台幣)", "總計金額", "總金額", "合計金額", "金額合計", "總計", "合計", "total"];

function parsePeriod(value: GridCell): { start: string | null; end: string | null } {
  const s = text(value);
  const m = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日[^\d]*?(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (!m) return { start: null, end: null };
  return { start: `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`, end: `${m[4]}-${pad(Number(m[5]))}-${pad(Number(m[6]))}` };
}

/** 明細表:找有「項目」與「金額」的表頭,往下讀到小計為止。 */
function parseLines(grid: Grid): { lines: ParsedExpenseLine[]; warnings: string[] } {
  const warnings: string[] = [];
  let header = -1;
  for (let r = 0; r < grid.length; r++) {
    const cells = (grid[r] ?? []).map(norm);
    if (cells.includes("項目") && (cells.includes("金額") || cells.includes("換算台幣金額"))) {
      header = r;
      break;
    }
  }
  if (header < 0) return { lines: [], warnings };
  const head = (grid[header] ?? []).map(norm);
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const cDate = col("日期");
  const cItem = col("項目");
  const cDesc = col("說明", "摘要");
  const cAmount = col("金額");
  const cCurrency = col("幣別");
  const cTwd = col("換算台幣金額");

  const lines: ParsedExpenseLine[] = [];
  let blanks = 0;
  for (let r = header + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const rowText = row.map(norm).join("");
    if (rowText.includes("小計") || rowText.includes("總計")) break;
    const item = cItem >= 0 ? text(row[cItem]) : "";
    const amount = cAmount >= 0 ? num(row[cAmount]) : null;
    const twdCell = cTwd >= 0 ? num(row[cTwd]) : null;
    if (!item && amount === null && twdCell === null) {
      // 表格預留的空白列(只有流水號):連續空幾列就當表格結束。
      if (++blanks >= 3) break;
      continue;
    }
    blanks = 0;
    const currency = cCurrency >= 0 ? norm(row[cCurrency]).toUpperCase() : "";
    const isTwd = currency === "" || ["NTD", "TWD", "NT$", "台幣", "新台幣"].includes(currency);
    const amountTwd = twdCell ?? (isTwd ? amount : null);
    if (amountTwd === null) warnings.push(`「${item || "(沒有項目名稱)"}」是外幣(${currency || "?"})又沒有換算台幣金額,沒有算進總額`);
    lines.push({
      date: cDate >= 0 ? (isoOf(row[cDate]) ?? text(row[cDate])) : "",
      item,
      description: cDesc >= 0 ? text(row[cDesc]) : "",
      amountTwd,
    });
  }
  return { lines, warnings };
}

/** 一張工作表讀不出金額就回 null。 */
export function parseExpenseGrid(grid: Grid): ParsedExpenseExcel | { error: string } {
  const warnings: string[] = [];
  const label = (name: string) => {
    const pos = findCell(grid, (n) => n === name);
    return pos ? valueRightOf(grid, pos) : null;
  };
  const periodLabel = findCell(grid, (n) => n === "出差期間");
  const period = periodLabel ? parsePeriod(valueRightOf(grid, periodLabel)) : { start: null, end: null };
  const { lines, warnings: lineWarnings } = parseLines(grid);
  warnings.push(...lineWarnings);

  // 總額:依標籤的優先順序找第一個讀得到數字的。
  let total: number | null = null;
  for (const wanted of TOTAL_LABELS) {
    const pos = findCell(grid, (n) => n === wanted.toLowerCase() || n.toLowerCase() === wanted.toLowerCase());
    if (!pos) continue;
    let value = numberRightOf(grid, pos);
    if (value === null) {
      // 數字在標籤的正下方。
      value = num(grid[pos.r + 1]?.[pos.c] ?? null);
    }
    if (value !== null) {
      total = value;
      break;
    }
  }
  const linesSum = lines.reduce((t, l) => t + (l.amountTwd ?? 0), 0);
  if (total === null && lines.length > 0 && linesSum > 0) {
    total = linesSum;
    warnings.push("表單上沒有算好的總額(可能是檔案還沒重新計算),改用明細加起來的金額,請確認");
  }
  if (total === null || !(total > 0)) return { error: "讀不到實際金額:找不到「總計金額」或明細。請確認是報支單匯出的檔案,或手動填寫實際金額" };
  if (lines.length > 0 && Math.abs(linesSum - total) > 1) {
    warnings.push(`表單上的總額 ${Math.round(total).toLocaleString("zh-TW")} 元,跟明細加起來的 ${Math.round(linesSum).toLocaleString("zh-TW")} 元對不上,請確認`);
  }

  const isTravel = !!periodLabel || lines.length > 0;
  return {
    kind: isTravel ? "travel" : "total",
    applicant: text(label("申請人")) || null,
    employeeNo: text(label("員工編號")) || null,
    destination: text(label("出差目的地")) || null,
    startDate: period.start,
    endDate: period.end,
    appliedDate: isoOf(label("申請日期")),
    totalTwd: Math.round(total),
    lines,
    warnings,
  };
}

/** 整本活頁簿:每張工作表各讀一次,取第一張讀得到金額的;都讀不到就回第一個錯誤。 */
export function parseExpenseWorkbook(sheets: { name: string; grid: Grid }[]): ParsedExpenseExcel | { error: string } {
  let firstError = "這個檔案裡沒有任何工作表";
  for (const [i, sheet] of sheets.entries()) {
    const result = parseExpenseGrid(sheet.grid);
    if (!("error" in result)) return result;
    if (i === 0) firstError = result.error;
  }
  return { error: firstError };
}

/** 填進核銷表單的說明:從哪個檔案、誰、哪裡、哪幾天,以及各項明細。 */
export function describeParsed(p: ParsedExpenseExcel): string {
  const head = ["ERP 報支單匯入", p.applicant, p.destination, p.startDate && p.endDate ? `${p.startDate}~${p.endDate}` : null].filter(Boolean).join(" ");
  const items = p.lines.filter((l) => l.amountTwd !== null).map((l) => `${l.item || "(未填項目)"} ${l.amountTwd!.toLocaleString("zh-TW")}`);
  const text = items.length > 0 ? `${head};明細:${items.join("、")}` : head;
  return text.length > 3900 ? `${text.slice(0, 3900)}…` : text;
}

/** 跟申請單對照,有出入就提醒(不擋:實際出差跟申請的日期、地點本來就可能有差)。 */
export function crossCheck(
  parsed: ParsedExpenseExcel,
  request: { type: string; startDate: string | null; endDate: string | null; destination: string | null }
): string[] {
  const out: string[] = [];
  if (request.type === "TRAVEL" && parsed.startDate && parsed.endDate && request.startDate && request.endDate) {
    const overlap = parsed.startDate <= request.endDate && parsed.endDate >= request.startDate;
    if (!overlap) out.push(`報支單的出差期間(${parsed.startDate}~${parsed.endDate})跟申請的(${request.startDate}~${request.endDate})沒有重疊,請確認是不是這一張的報支單`);
  }
  if (request.type === "TRAVEL" && parsed.destination && request.destination) {
    const a = parsed.destination.replace(/\s/g, "");
    const b = request.destination.replace(/\s/g, "");
    if (!a.includes(b) && !b.includes(a)) out.push(`報支單的目的地「${parsed.destination}」跟申請的「${request.destination}」不同,請確認`);
  }
  return out;
}

const OTHER_SUBJECT = "其他";

const stripCode = (subject: string) => subject.replace(/^\d[\d-]*\s*/, "");
function subjectMatches(item: string, subject: string): boolean {
  const name = stripCode(subject).replace(/\s/g, "");
  if (name && (item.includes(name) || name.includes(item))) return true;
  return stripCode(subject)
    .split(/[-/ ]+/)
    .filter((t) => t.length >= 2)
    .some((t) => item.includes(t));
}

/**
 * 把報支單的明細對到這一類申請的會計科目,給核銷表單預先填好「實際明細」:
 * 項目名稱跟科目名稱(不含代碼)有重疊(「高鐵」不會對到「交通」,只有名稱真的有重疊才對)、而且只對到一個科目,就算同一個科目;對不到或分不出來的歸「其他」,同科目合併。
 * 明細讀不出來、或明細加起來跟表單總額對不上(有外幣沒換算…),就整筆總額放一列「其他」,不要猜。
 */
export function suggestLinesFromExcel(parsed: Pick<ParsedExpenseExcel, "totalTwd" | "lines">, subjects: string[]): { subject: string; amount: number }[] {
  const priced = parsed.lines.filter((l) => l.amountTwd !== null && l.amountTwd > 0);
  const sum = Math.round(priced.reduce((t, l) => t + (l.amountTwd ?? 0), 0));
  if (priced.length === 0 || sum !== parsed.totalTwd) return [{ subject: OTHER_SUBJECT, amount: parsed.totalTwd }];
  const bySubject = new Map<string, number>();
  for (const l of priced) {
    const item = l.item.replace(/\s/g, "");
    // 科目名稱前面的代碼(6313-02)不比對;名稱用「-」「/」切成幾段,項目名稱含其中一段就算沾到。只有恰好沾到一個科目才採用(國內 / 國外的住宿費這種分不出來的歸「其他」)。
    const hits = item ? subjects.filter((s) => subjectMatches(item, s)) : [];
    const subject = hits.length === 1 ? hits[0] : OTHER_SUBJECT;
    bySubject.set(subject, (bySubject.get(subject) ?? 0) + Math.round(l.amountTwd ?? 0));
  }
  return [...bySubject].map(([subject, amount]) => ({ subject, amount }));
}
