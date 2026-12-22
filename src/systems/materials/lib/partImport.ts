import { validatePart, type CleanPart, type PartInput } from "@/systems/materials/lib/materials";

/**
 * 料號 Excel 匯入的解析與規劃。純函式:吃一張「格子表」(列 × 欄的值),不碰檔案與資料庫。
 *
 * 規則:
 *   - 表頭在前 15 列內找(要同時有「料號」與「品名」),欄位用名稱對、順序不拘、認中英別名;認不得的欄位忽略並提醒。
 *   - 每一列用跟手動新增同一個 validatePart 檢查;有錯的列不寫入、其餘照匯,錯誤逐列回報(Excel 的列號)。
 *   - 檔案內重複的料號(不分大小寫),第二次起算錯誤。
 *   - 資料庫裡已經有的料號:模式 skip = 略過(預設);update = 以檔案為準更新,空白格不覆蓋原值。
 */

export const MAX_IMPORT_ROWS = 5000;
const HEADER_SEARCH_ROWS = 15;

export type ImportMode = "skip" | "update";

type Field = "partNo" | "name" | "spec" | "category" | "unit" | "vendor" | "manufacturer" | "mpn" | "refPrice" | "currency" | "leadTimeDays" | "moq" | "note" | "status";

/** 表頭別名(比對前一律 normalizeHeader)。 */
const ALIASES: Record<Field, string[]> = {
  partNo: ["料號", "料号", "料件編號", "物料編號", "物料料號", "partno", "partnumber", "pn", "p/n"],
  name: ["品名", "名稱", "物料名稱", "品名/名稱", "description", "name", "partname"],
  spec: ["規格", "规格", "spec", "specification"],
  category: ["分類", "類別", "category"],
  unit: ["單位", "unit", "uom"],
  vendor: ["廠商", "供應商", "預設廠商", "vendor", "supplier"],
  manufacturer: ["製造商", "廠牌", "品牌", "manufacturer", "brand"],
  mpn: ["製造商型號", "型號", "mpn", "model"],
  refPrice: ["參考單價", "單價", "price", "unitprice", "refprice"],
  currency: ["幣別", "currency"],
  leadTimeDays: ["交期", "交期天", "leadtime", "leadtimedays"],
  moq: ["moq", "最小訂購量", "最小訂購", "最小訂購數量"],
  note: ["備註", "note", "remark", "remarks"],
  status: ["狀態", "status"],
};

/** 表頭正規化:小寫,去掉空白、括號、星號(必填記號)、斜線、冒號、底線與連字號。 */
export function normalizeHeader(h: unknown): string {
  return cellText(h)
    .toLowerCase()
    .replace(/[\s()()()*＊:：/\\._\-]/g, "")
    .replace(/[（）]/g, "");
}

const FIELD_OF_HEADER = new Map<string, Field>();
for (const [field, names] of Object.entries(ALIASES) as [Field, string[]][]) {
  for (const n of names) FIELD_OF_HEADER.set(normalizeHeader(n), field);
}

/** Excel 儲存格的值變成乾淨的字串(日期轉 yyyy-mm-dd;數字不加千分位)。 */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.replace(/\s+/g, " ").trim();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return "";
}

export type VendorRef = { id: string; name: string; /** 畫面上的代號(自訂的或 V0001)。 */ code: string; active: boolean };

/** 欄位值(給 validatePart 的 raw 輸入;空白格是 null)。 */
function rawValue(v: unknown): string | number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = cellText(v);
  return t === "" ? null : t;
}

const ACTIVE_WORDS = new Set(["啟用", "启用", "active", "y", "yes", "是", "1", "true", "有效"]);
const INACTIVE_WORDS = new Set(["停用", "inactive", "n", "no", "否", "0", "false", "無效"]);

function parseStatus(v: unknown): boolean | "bad" | null {
  const t = cellText(v).toLowerCase();
  if (t === "") return null;
  if (ACTIVE_WORDS.has(t)) return true;
  if (INACTIVE_WORDS.has(t)) return false;
  return "bad";
}

export type ParsedPartRow = {
  /** Excel 裡的列號(1 開始)。 */
  rowNo: number;
  part: CleanPart;
  /** 這一列「真的有填」的欄位(更新模式只改這些;空白格不覆蓋原值)。 */
  present: (keyof CleanPart)[];
};

export type ImportRowError = { rowNo: number; partNo: string; name: string; message: string };

export type ParsedPartSheet = {
  /** 致命問題(找不到表頭、列數太多):有值就不用看其他欄位。 */
  fatal: string | null;
  rows: ParsedPartRow[];
  errors: ImportRowError[];
  /** 表頭有、但認不得的欄位名稱(忽略掉了)。 */
  ignoredColumns: string[];
};

export function parsePartGrid(grid: unknown[][], vendors: VendorRef[]): ParsedPartSheet {
  const empty = (fatal: string): ParsedPartSheet => ({ fatal, rows: [], errors: [], ignoredColumns: [] });

  // 1. 找表頭列:前 15 列裡第一個同時有「料號」與「品名」的列。
  let headerIdx = -1;
  const columns = new Map<Field, number>();
  let ignored: string[] = [];
  for (let r = 0; r < Math.min(grid.length, HEADER_SEARCH_ROWS) && headerIdx < 0; r++) {
    const row = grid[r] ?? [];
    const found = new Map<Field, number>();
    const unknown: string[] = [];
    row.forEach((cell, c) => {
      const raw = cellText(cell);
      if (raw === "") return;
      const f = FIELD_OF_HEADER.get(normalizeHeader(raw));
      if (f && !found.has(f)) found.set(f, c);
      else if (!f) unknown.push(raw);
    });
    if (found.has("partNo") && found.has("name")) {
      headerIdx = r;
      for (const [f, c] of found) columns.set(f, c);
      ignored = unknown;
    }
  }
  if (headerIdx < 0) return empty("找不到表頭列:前 15 列內需要有「料號」與「品名」兩個欄位名稱(可以下載範本)");

  const dataRows = grid.length - headerIdx - 1;
  if (dataRows > MAX_IMPORT_ROWS + 1000) return empty(`資料太多了(超過 ${MAX_IMPORT_ROWS} 筆),請分檔匯入`);

  const vendorByKey = new Map<string, VendorRef>();
  for (const v of vendors) {
    vendorByKey.set(v.name.trim().toLowerCase(), v);
    vendorByKey.set(v.code.trim().toLowerCase(), v);
  }

  const get = (row: unknown[], f: Field): unknown => {
    const c = columns.get(f);
    return c === undefined ? null : (row[c] ?? null);
  };

  const rows: ParsedPartRow[] = [];
  const errors: ImportRowError[] = [];
  const seen = new Map<string, number>();
  let counted = 0;

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    if (row.every((c) => cellText(c) === "")) continue; // 整列空白:略過
    counted++;
    const rowNo = r + 1;
    const partNoText = cellText(get(row, "partNo"));
    const nameText = cellText(get(row, "name"));
    const fail = (message: string) => errors.push({ rowNo, partNo: partNoText, name: nameText, message });
    if (counted > MAX_IMPORT_ROWS) {
      if (counted === MAX_IMPORT_ROWS + 1) errors.push({ rowNo, partNo: partNoText, name: nameText, message: `超過 ${MAX_IMPORT_ROWS} 筆的上限,從這一列起都沒有處理,請分檔匯入` });
      continue;
    }

    // 廠商:用名稱或代號對主檔,對不到不自動建。
    let defaultVendorId: string | null = null;
    const vendorText = cellText(get(row, "vendor"));
    if (vendorText) {
      const v = vendorByKey.get(vendorText.toLowerCase());
      if (!v) {
        fail(`找不到廠商「${vendorText}」(請先到「廠商」建立,或改成已有的名稱 / 代號)`);
        continue;
      }
      if (!v.active) {
        fail(`廠商「${v.name}」已停用`);
        continue;
      }
      defaultVendorId = v.id;
    }

    const status = parseStatus(get(row, "status"));
    if (status === "bad") {
      fail(`狀態「${cellText(get(row, "status"))}」看不懂(請填「啟用」或「停用」)`);
      continue;
    }

    const input: PartInput = {
      partNo: partNoText,
      name: nameText,
      spec: cellText(get(row, "spec")),
      category: cellText(get(row, "category")),
      unit: cellText(get(row, "unit")),
      manufacturer: cellText(get(row, "manufacturer")),
      mpn: cellText(get(row, "mpn")),
      refPrice: rawValue(get(row, "refPrice")),
      currency: cellText(get(row, "currency")),
      leadTimeDays: rawValue(get(row, "leadTimeDays")),
      moq: rawValue(get(row, "moq")),
      defaultVendorId,
      note: cellText(get(row, "note")),
      active: status ?? true,
    };
    const checked = validatePart(input);
    if (!checked.ok) {
      fail(checked.error);
      continue;
    }
    const part = checked.value;
    const first = seen.get(part.partKey);
    if (first !== undefined) {
      fail(`料號「${part.partNo}」與第 ${first} 列重複(只採用第一次出現的那一列)`);
      continue;
    }
    seen.set(part.partKey, rowNo);

    const present: (keyof CleanPart)[] = [];
    const has = (f: Field) => cellText(get(row, f)) !== "";
    if (has("name")) present.push("name");
    if (has("spec")) present.push("spec");
    if (has("category")) present.push("category");
    if (has("unit")) present.push("unit");
    if (has("manufacturer")) present.push("manufacturer");
    if (has("mpn")) present.push("mpn");
    if (has("refPrice")) present.push("refPrice");
    if (has("currency")) present.push("currency");
    if (has("leadTimeDays")) present.push("leadTimeDays");
    if (has("moq")) present.push("moq");
    if (defaultVendorId) present.push("defaultVendorId");
    if (has("note")) present.push("note");
    if (status !== null) present.push("active");
    rows.push({ rowNo, part, present });
  }
  return { fatal: null, rows, errors, ignoredColumns: ignored };
}

export type ImportPlan = {
  creates: ParsedPartRow[];
  /** 已存在、要更新的(existingId 是資料庫裡那一筆)。 */
  updates: { row: ParsedPartRow; existingId: string }[];
  /** 已存在、模式是略過的。 */
  skipped: ParsedPartRow[];
};

export function planPartImport(rows: ParsedPartRow[], existing: Map<string, { id: string }>, mode: ImportMode): ImportPlan {
  const plan: ImportPlan = { creates: [], updates: [], skipped: [] };
  for (const row of rows) {
    const hit = existing.get(row.part.partKey);
    if (!hit) plan.creates.push(row);
    else if (mode === "update") plan.updates.push({ row, existingId: hit.id });
    else plan.skipped.push(row);
  }
  return plan;
}

/** 更新模式要寫進資料庫的欄位:只有檔案裡有填的(料號本身與比對鍵不動)。 */
export function updateDataOf(row: ParsedPartRow): Partial<Omit<CleanPart, "partNo" | "partKey">> {
  const data: Record<string, unknown> = {};
  for (const f of row.present) data[f] = row.part[f];
  return data as Partial<Omit<CleanPart, "partNo" | "partKey">>;
}
