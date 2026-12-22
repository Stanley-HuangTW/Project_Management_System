import type { MaterialsRole } from "@/shared/lib/userSystemRoles";

/**
 * 物料採購系統的純邏輯(不碰資料庫):角色權限、料號 / 廠商欄位的整理與檢查。
 * 料號 Excel 匯入也用同一組 validatePart,所以手動新增與匯入的規則一定一樣。
 */

/** 在物料採購系統裡的有效角色:管理者(ADMIN)一律等同物料管理;沒有角色 = 不能進。 */
export function effectiveMaterialsRole(user: { role: string; materialsRole: MaterialsRole | null }): MaterialsRole | null {
  if (user.role === "ADMIN") return "MANAGER";
  return user.materialsRole;
}

/** 建立 / 修改料號與廠商:採購與物料管理。請購人只能查。 */
export function canEditMasterData(role: MaterialsRole | null): boolean {
  return role === "BUYER" || role === "MANAGER";
}

export const CURRENCIES = ["TWD", "USD", "CNY", "EUR", "JPY", "HKD"] as const;

export const LIMITS = {
  partNo: 60,
  name: 200,
  spec: 500,
  short: 100,
  note: 1000,
  address: 300,
  maxPrice: 1_000_000_000,
  maxInt: 1_000_000_000,
} as const;

/** 料號的比對鍵:去頭尾空白、連續空白併成一格、轉大寫。「ab-01」與「AB-01」是同一個料號。 */
export function partKeyOf(partNo: string): string {
  return partNo.trim().replace(/\s+/g, " ").toUpperCase();
}

export type PartInput = {
  partNo: string;
  name: string;
  spec?: string | null;
  category?: string | null;
  unit?: string | null;
  manufacturer?: string | null;
  mpn?: string | null;
  refPrice?: number | string | null;
  currency?: string | null;
  leadTimeDays?: number | string | null;
  moq?: number | string | null;
  defaultVendorId?: string | null;
  note?: string | null;
  active?: boolean;
};

export type CleanPart = {
  partNo: string;
  partKey: string;
  name: string;
  spec: string;
  category: string;
  unit: string;
  manufacturer: string;
  mpn: string;
  refPrice: number | null;
  currency: string;
  leadTimeDays: number | null;
  moq: number | null;
  defaultVendorId: string | null;
  note: string;
  active: boolean;
};

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
const cleanMultiline = (v: string | null | undefined) => (v ?? "").replace(/\r\n?/g, "\n").trim();

function tooLong(label: string, v: string, max: number): string | null {
  return v.length > max ? `${label}太長了(最多 ${max} 個字)` : null;
}

function blank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

/** 空白 = null;其他必須是 0 以上的數字(整數時要整數)。 */
function nonNegative(label: string, v: unknown, opts: { integer: boolean; max: number }): Checked<number | null> {
  if (blank(v)) return { ok: true, value: null };
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label}必須是 0 以上的數字` };
  if (opts.integer && !Number.isInteger(n)) return { ok: false, error: `${label}必須是整數` };
  if (n > opts.max) return { ok: false, error: `${label}太大了` };
  // 單價最多 4 位小數(資料表是 Decimal(14,4))。
  return { ok: true, value: opts.integer ? n : Math.round(n * 10000) / 10000 };
}

/** 幣別:空白 = TWD;不分大小寫;只收清單裡的。 */
export function checkCurrency(v: string | null | undefined): Checked<string> {
  const c = clean(v).toUpperCase();
  if (c === "") return { ok: true, value: "TWD" };
  if (!(CURRENCIES as readonly string[]).includes(c)) return { ok: false, error: `不認得的幣別「${clean(v)}」(可用:${CURRENCIES.join("、")})` };
  return { ok: true, value: c };
}

export function validatePart(input: PartInput): Checked<CleanPart> {
  const partNo = clean(input.partNo);
  if (!partNo) return { ok: false, error: "請填料號" };
  const name = clean(input.name);
  if (!name) return { ok: false, error: "請填品名" };
  const spec = cleanMultiline(input.spec);
  const category = clean(input.category);
  const unit = clean(input.unit) || "pcs";
  const manufacturer = clean(input.manufacturer);
  const mpn = clean(input.mpn);
  const note = cleanMultiline(input.note);
  const lengthError =
    tooLong("料號", partNo, LIMITS.partNo) ??
    tooLong("品名", name, LIMITS.name) ??
    tooLong("規格", spec, LIMITS.spec) ??
    tooLong("分類", category, LIMITS.short) ??
    tooLong("單位", unit, 20) ??
    tooLong("製造商", manufacturer, LIMITS.short) ??
    tooLong("製造商型號", mpn, LIMITS.short) ??
    tooLong("備註", note, LIMITS.note);
  if (lengthError) return { ok: false, error: lengthError };
  const currency = checkCurrency(input.currency);
  if (!currency.ok) return currency;
  const refPrice = nonNegative("參考單價", input.refPrice, { integer: false, max: LIMITS.maxPrice });
  if (!refPrice.ok) return refPrice;
  const leadTimeDays = nonNegative("交期(天)", input.leadTimeDays, { integer: true, max: 3650 });
  if (!leadTimeDays.ok) return leadTimeDays;
  const moq = nonNegative("最小訂購量", input.moq, { integer: true, max: LIMITS.maxInt });
  if (!moq.ok) return moq;
  return {
    ok: true,
    value: {
      partNo,
      partKey: partKeyOf(partNo),
      name,
      spec,
      category,
      unit,
      manufacturer,
      mpn,
      refPrice: refPrice.value,
      currency: currency.value,
      leadTimeDays: leadTimeDays.value,
      moq: moq.value,
      defaultVendorId: input.defaultVendorId || null,
      note,
      active: input.active ?? true,
    },
  };
}

export type VendorInput = {
  code?: string | null;
  name: string;
  taxId?: string | null;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  paymentTerms?: string | null;
  currency?: string | null;
  note?: string | null;
  active?: boolean;
};

export type CleanVendor = {
  code: string | null;
  name: string;
  taxId: string;
  contact: string;
  phone: string;
  email: string;
  address: string;
  paymentTerms: string;
  currency: string;
  note: string;
  active: boolean;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateVendor(input: VendorInput): Checked<CleanVendor> {
  const name = clean(input.name);
  if (!name) return { ok: false, error: "請填廠商名稱" };
  const code = clean(input.code);
  const taxId = clean(input.taxId);
  const contact = clean(input.contact);
  const phone = clean(input.phone);
  const email = clean(input.email);
  const address = clean(input.address);
  const paymentTerms = clean(input.paymentTerms);
  const note = cleanMultiline(input.note);
  const lengthError =
    tooLong("廠商名稱", name, LIMITS.name) ??
    tooLong("廠商代號", code, 30) ??
    tooLong("統一編號", taxId, 20) ??
    tooLong("聯絡人", contact, LIMITS.short) ??
    tooLong("電話", phone, 50) ??
    tooLong("Email", email, 200) ??
    tooLong("地址", address, LIMITS.address) ??
    tooLong("付款條件", paymentTerms, LIMITS.short) ??
    tooLong("備註", note, LIMITS.note);
  if (lengthError) return { ok: false, error: lengthError };
  if (email && !EMAIL.test(email)) return { ok: false, error: "Email 格式不正確" };
  const currency = checkCurrency(input.currency);
  if (!currency.ok) return currency;
  return {
    ok: true,
    value: { code: code || null, name, taxId, contact, phone, email, address, paymentTerms, currency: currency.value, note, active: input.active ?? true },
  };
}

/** 畫面上的廠商代號:有自訂就用自訂的,沒有就用流水號排成 V0001。 */
export function vendorDisplayCode(v: { code: string | null; number: number }): string {
  return v.code ?? `V${String(v.number).padStart(4, "0")}`;
}

/** 畫面上的申請單號:MR-0001。 */
export function requestNo(number: number): string {
  return `MR-${String(number).padStart(4, "0")}`;
}

/** 進度紀錄上記的操作人:代理人代操作時標「(代理人 X 代)」,跟其他系統的代理人標示一致。 */
export function actorNameOf(session: { name: string; delegation?: boolean; impersonatorName?: string }): string {
  return session.delegation && session.impersonatorName ? `${session.name}(代理人 ${session.impersonatorName} 代)` : session.name;
}
