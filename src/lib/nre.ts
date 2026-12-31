import type { CostCategory } from "@prisma/client";
import { isValidIsoDate } from "@/shared/lib/timesheet";
import type { ExpenseSubjectType } from "@/shared/lib/expenseSubjects";
import { withWeekday } from "@/shared/lib/weekdayLabel";

/**
 * NRE(一次性工程費用)報價單 — 純邏輯。
 *
 * 報價單是估算與報價的依據,逐列填:類別、細項說明、估算基礎、數量、單價、金額、備註。
 * 它跟預算的「核准預算」是兩件事:這裡的合計不會寫進核准預算,兩邊各自獨立。
 *
 * 「委託開發」這一類比較特別:委託外部單位開發的項目,有委託單位、委託項目、時間範圍,
 * 而且可以指定是哪一個階段、或是涵蓋整個專案(不屬於任何一個階段)。
 */

/** 報價單的類別(照畫面上的先後):對照費用申請的 I01 樣機製作、I02 物料設備-測試、I03 模具與治具、I04 委外與認證(委託開發 + 認證)、I05 出差費用。 */
export const NRE_CATEGORIES = ["LABOUR", "PROTOTYPE", "EQUIPMENT", "TOOLING", "COMMISSIONED", "CERTIFICATION", "TRAVEL"] as const;
export type NreCategoryKey = (typeof NRE_CATEGORIES)[number];

export const NRE_LABELS: Record<NreCategoryKey, string> = {
  LABOUR: "研發人力工時",
  PROTOTYPE: "樣機製作",
  EQUIPMENT: "物料設備-測試",
  TOOLING: "模具與治具",
  COMMISSIONED: "委外設計",
  CERTIFICATION: "委外認證",
  TRAVEL: "出差費用",
};

/**
 * 畫面上(NRE 報價單的各類別表、預算頁的各類別表)用的類別名稱:跟報價單的大項一樣,前面加代碼 I01 ~ I06(研發人力是 I06)。
 * 不動 NRE_LABELS——Excel 匯出入的區塊表頭靠它認欄位;這份只管畫面。I04 委外與認證有兩個類別:I04 委外設計、I04 委外認證。
 */
export const NRE_DISPLAY_LABELS: Record<NreCategoryKey, string> = {
  LABOUR: "I06 研發人力",
  PROTOTYPE: "I01 樣機製作",
  EQUIPMENT: "I02 物料設備-測試",
  TOOLING: "I03 模具與治具",
  COMMISSIONED: "I04 委外設計",
  CERTIFICATION: "I04 委外認證",
  TRAVEL: "I05 出差費用",
};

/** 「各類別」表的列:I04 委外與認證(委外設計 + 委外認證)合併成一列,其餘一列一個類別。明細仍分類別。 */
export const NRE_CATEGORY_ROWS: { key: NreCategoryKey; label: string; categories: NreCategoryKey[] }[] = [
  { key: "PROTOTYPE", label: NRE_DISPLAY_LABELS.PROTOTYPE, categories: ["PROTOTYPE"] },
  { key: "EQUIPMENT", label: NRE_DISPLAY_LABELS.EQUIPMENT, categories: ["EQUIPMENT"] },
  { key: "TOOLING", label: NRE_DISPLAY_LABELS.TOOLING, categories: ["TOOLING"] },
  { key: "COMMISSIONED", label: "I04 委外與認證", categories: ["COMMISSIONED", "CERTIFICATION"] },
  { key: "TRAVEL", label: NRE_DISPLAY_LABELS.TRAVEL, categories: ["TRAVEL"] },
  { key: "LABOUR", label: NRE_DISPLAY_LABELS.LABOUR, categories: ["LABOUR"] },
];

/** 改名之前的類別名稱:舊版匯出的 Excel 區塊表頭還是這些,匯入時要認得。 */
export const NRE_LEGACY_LABELS: Record<string, NreCategoryKey> = {
  委託開發: "COMMISSIONED",
  打樣與樣品: "PROTOTYPE",
  驗證與認證: "CERTIFICATION",
};

/**
 * 報價單畫面上的大項(跟費用申請的 A–E 一樣),一個大項可以含好幾個類別:I04 委外與認證 = 委外設計(委託開發)+ 委外認證,
 * 選的會計科目決定存成哪一個。外部單位的研發工時(LABOUR)併進 I04:新的工時直接填在 I04(存成委外設計),
 * 以前填在「研發人力工時」的舊資料類別不變、也顯示在 I04 區,金額與已進核准預算的標記都不動。
 */
export type NreSection = { key: string; code: string; label: string; hint: string; categories: NreCategoryKey[] };
export const NRE_SECTIONS: NreSection[] = [
  { key: "A", code: "I01", label: "樣機製作 (Proto Plan)", hint: "開發階段樣品製作相關費用,如:物料、PCB 製作、機台模型購買、客製件單體 / 模具費用。", categories: ["PROTOTYPE"] },
  { key: "B", code: "I02", label: "物料設備-測試 (Material & Equipment / 雜費)", hint: "RD 測試用設備與材料、競品(工程分析 / 拆解研究)、市場宣傳 / 文宣費用、工廠生產用設備 / 治具。", categories: ["EQUIPMENT"] },
  { key: "C", code: "I03", label: "模具與治具 (Tooling)", hint: "模具廠商費用(開模 / 開模相關治具)。", categories: ["TOOLING"] },
  { key: "D", code: "I04", label: "委外與認證 (3rd Party Services)", hint: "委外設計費用(勞務費 / NRE)、委外認證費用,外部單位或外部人員投入的研發工時(電路、機構、韌體、軟體設計等)也填在這裡——數量填工時、單價填時薪,金額自動相乘。可以填委託單位、時間範圍,以及範圍——哪一個階段、或涵蓋整個專案(涵蓋整個專案的每個階段都看得到,整個專案的合計只算一次)。", categories: ["COMMISSIONED", "CERTIFICATION", "LABOUR"] },
  { key: "E", code: "I05", label: "出差費用 (Travel Expenses)", hint: "國內外出差相關費用。", categories: ["TRAVEL"] },
];

/** 畫面上的大項 → 費用申請的類型(會計科目清單用那一類設定的)。研發人力工時沒有。 */
export const NRE_SECTION_EXPENSE_TYPE: Record<string, ExpenseSubjectType> = {
  A: "PROTO",
  B: "EQUIPMENT",
  C: "TOOLING",
  D: "THIRD_PARTY",
  E: "TRAVEL",
};

/** 可以涵蓋整個專案(不掛階段)、有時間範圍的類別:I04 委外與認證的兩個。 */
export const NRE_PROJECT_WIDE_CATEGORIES = ["COMMISSIONED", "CERTIFICATION"] as const satisfies readonly NreCategoryKey[];
export const canCoverWholeProject = (category: NreCategoryKey): boolean => (NRE_PROJECT_WIDE_CATEGORIES as readonly string[]).includes(category);

/**
 * NRE 報價單的每一類,對到預算的哪一個費用類別(階段預算「各類別」那張表)。
 * 研發人力工時 → 人力、樣機製作 → 樣機製作(材料)、物料設備-測試 → 物料設備-測試(其他)、委外設計 → 委外設計(委外)、
 * 委外認證 → 委外認證、模具與治具、出差費用同名。
 */
export const NRE_COST_CATEGORY: Record<NreCategoryKey, CostCategory> = {
  LABOUR: "LABOUR",
  COMMISSIONED: "OUTSOURCING",
  TOOLING: "TOOLING",
  PROTOTYPE: "MATERIAL",
  CERTIFICATION: "CERTIFICATION",
  EQUIPMENT: "OTHER",
  TRAVEL: "TRAVEL",
};

/** 報價單各類的金額(同一類可以有好幾筆),換成預算的費用類別;沒有的類別不出現。 */
export function nreByCostCategory(groups: { category: NreCategoryKey; amount: number }[]): {
  byCategory: Partial<Record<CostCategory, number>>;
  total: number;
} {
  const byCategory: Partial<Record<CostCategory, number>> = {};
  let total = 0;
  for (const g of groups) {
    const target = NRE_COST_CATEGORY[g.category];
    byCategory[target] = (byCategory[target] ?? 0) + g.amount;
    total += g.amount;
  }
  return { byCategory, total };
}

/** 每一類的說明與欄位名稱——研發人力是外部單位的工時,數量放工時、單價放時薪。 */
export const NRE_CATEGORY_GUIDE: Record<
  NreCategoryKey,
  {
    hint: string;
    vendorLabel: string;
    quantityLabel: string;
    unitPriceLabel: string;
    descriptionExample: string;
    basisExample: string;
    /** 第一個欄位的名稱:大多是「細項說明」,委託開發是「委託項目」。 */
    descriptionLabel: string;
  }
> = {
  LABOUR: {
    hint: "外部單位或外部人員投入的研發工時(電路、機構、韌體、軟體設計等)。填工時與時薪,金額自動相乘。",
    vendorLabel: "外部單位 / 人員",
    quantityLabel: "工時(小時)",
    unitPriceLabel: "時薪(元)",
    descriptionExample: "機構 / 電路設計、軟韌體客製化",
    basisExample: "3 位工程師 × 3 個月",
    descriptionLabel: "細項說明",
  },
  COMMISSIONED: {
    hint: "委託外部單位開發的項目(例如委外設計、委託開發軟體或模組):填委託單位、委託項目、時間範圍,以及範圍——哪一個階段、或涵蓋整個專案(涵蓋整個專案的每個階段都看得到,整個專案的合計只算一次)。",
    vendorLabel: "委託單位",
    quantityLabel: "數量",
    unitPriceLabel: "單價(元)",
    descriptionExample: "主控板硬體設計與打樣",
    basisExample: "依合約,分三期付款",
    descriptionLabel: "委託項目",
  },
  TOOLING: {
    hint: "外殼鋼模、生產組裝治具、電測夾具——通常是 NRE 裡佔比最高的一塊。",
    vendorLabel: "廠商",
    quantityLabel: "數量",
    unitPriceLabel: "單價(元)",
    descriptionExample: "外殼塑膠射出鋼模(全套主體 + 按鍵)",
    basisExample: "1 套,壽命約 30 萬模次",
    descriptionLabel: "細項說明",
  },
  PROTOTYPE: {
    hint: "量產前各階段的打樣與測試樣品:PCB 打樣、3D 列印、CNC 外觀樣品、小批量試產。",
    vendorLabel: "廠商",
    quantityLabel: "數量",
    unitPriceLabel: "單價(元)",
    descriptionExample: "PCB 電路板快速打樣(PCBA)",
    basisExample: "5 片(功能驗證用)",
    descriptionLabel: "細項說明",
  },
  CERTIFICATION: {
    hint: "環境、壽命等信賴度測試,以及法規認證(CE、FCC、BSMI)的實驗室費用與規費。",
    vendorLabel: "實驗室 / 代辦",
    quantityLabel: "數量",
    unitPriceLabel: "單價(元)",
    descriptionExample: "法規安規認證(CE / FCC 規費與代辦)",
    basisExample: "專案打包",
    descriptionLabel: "細項說明",
  },
  EQUIPMENT: {
    hint: "RD 測試用設備與材料、競品(工程分析 / 拆解研究)、市場宣傳 / 文宣費用、工廠生產用設備 / 治具。",
    vendorLabel: "廠商",
    quantityLabel: "數量",
    unitPriceLabel: "單價(元)",
    descriptionExample: "RD 測試用示波器",
    basisExample: "1 台",
    descriptionLabel: "細項說明",
  },
  TRAVEL: {
    hint: "國內外出差相關費用(交通、住宿、日支、其他)。",
    vendorLabel: "出差地點 / 對象",
    quantityLabel: "人天 / 次數",
    unitPriceLabel: "單價(元)",
    descriptionExample: "赴客戶端驗證測試",
    basisExample: "2 人 × 3 天",
    descriptionLabel: "細項說明",
  },
};

/** 「涵蓋整個專案」在範圍欄位裡的名字(存的是 phaseId = null)。 */
export const WHOLE_PROJECT_LABEL = "整個專案";

/** 時間範圍的顯示:"2026-10-08(週四) ~ 2026-12-31(週四)";沒填是空字串。 */
export function formatDateRange(start: string | null, end: string | null): string {
  return start && end ? `${withWeekday(start)} ~ ${withWeekday(end)}` : "";
}

export type NreLineInput = {
  category: NreCategoryKey;
  /** 這一列掛在哪個階段;null = 涵蓋整個專案(只有委外設計、委外認證可以)。 */
  phaseId: string | null;
  /** 時間範圍,"YYYY-MM-DD"(只有委外設計、委外認證有;起訖要一起填或一起空白)。 */
  startDate: string | null;
  endDate: string | null;
  description: string;
  basis: string;
  vendor: string;
  quantity: number | null;
  unitPrice: number | null;
  /** 直接填的金額;數量與單價都有時以相乘為準。 */
  amount: number;
  note: string;
  /** 子項(NreSubItem 的 id)與會計科目「代碼 名稱」。沒給(undefined)= 不動這兩個欄位(例如 Excel 匯入沒有這兩欄);null = 清掉。 */
  subItemId?: string | null;
  subject?: string | null;
};

export const MAX_NRE_LINES_PER_PHASE = 200;
export const MAX_NRE_AMOUNT = 2_000_000_000;

/** 數量與單價都大於 0 才是相乘算出來的金額;任一個是 0 或沒填,金額由使用者自己填(預算金額)。 */
export function isNreAmountComputed(quantity: number | null, unitPrice: number | null): boolean {
  return quantity !== null && unitPrice !== null && quantity > 0 && unitPrice > 0;
}

/** 算得出來就是數量 × 單價,四捨五入到元;否則用直接填的金額。 */
export function resolveNreAmount(input: Pick<NreLineInput, "quantity" | "unitPrice" | "amount">): number {
  const { quantity, unitPrice } = input;
  if (isNreAmountComputed(quantity, unitPrice)) return Math.round(quantity! * unitPrice!);
  return Math.round(input.amount);
}

/** 存之前的檢查——回傳錯誤訊息,沒問題回 null。 */
export function validateNreLine(input: NreLineInput): string | null {
  if (!NRE_CATEGORIES.includes(input.category)) return "不認得這個類別";
  const label = NRE_CATEGORY_GUIDE[input.category].descriptionLabel;
  if (input.description.trim() === "") return `請填${label}`;
  if (input.description.length > 200) return `${label}太長了(上限 200 字)`;
  if (!canCoverWholeProject(input.category)) {
    if (input.phaseId === null) return "只有委外設計、委外認證可以涵蓋整個專案,其他類別要屬於一個階段";
    if (input.startDate !== null || input.endDate !== null) return "只有委外設計、委外認證有時間範圍";
  } else if (input.startDate !== null || input.endDate !== null) {
    if (input.startDate === null || input.endDate === null) return "時間範圍要填起訖兩個日期,或兩個都不填";
    if (!isValidIsoDate(input.startDate) || !isValidIsoDate(input.endDate)) return "時間範圍的日期格式不對(請用 2026-10-08)";
    if (input.endDate < input.startDate) return "時間範圍的結束日不能早於開始日";
  }
  if (input.basis.length > 200) return "估算基礎太長了(上限 200 字)";
  if (input.vendor.length > 100) return "廠商 / 人員太長了(上限 100 字)";
  if (input.note.length > 500) return "備註太長了(上限 500 字)";
  if ((input.subject ?? "").length > 80) return "會計科目太長了(上限 80 字)";
  if (input.quantity !== null && (!Number.isFinite(input.quantity) || input.quantity < 0)) return "數量必須是 0 或正數";
  if (input.unitPrice !== null && (!Number.isFinite(input.unitPrice) || input.unitPrice < 0)) return "單價必須是 0 或正數";
  if (!Number.isFinite(input.amount) || input.amount < 0) return "金額必須是 0 或正數";
  if (resolveNreAmount(input) > MAX_NRE_AMOUNT) return "金額太大了";
  return null;
}

export type NreProjectSummary = {
  /** 每個階段一列(照階段的順序,沒填報價單的階段也在,金額是 0)。 */
  rows: { phaseId: string; phaseName: string; byCategory: Record<NreCategoryKey, number>; total: number }[];
  /** 涵蓋整個專案(不屬於任何階段)的委託開發。 */
  projectWide: { byCategory: Record<NreCategoryKey, number>; total: number };
  /** 全部加起來:各階段加上涵蓋整個專案的。 */
  byCategory: Record<NreCategoryKey, number>;
  total: number;
};

/** 整個專案的 NRE:各階段報價單的每一類小計與合計、涵蓋整個專案的委託開發,以及全部加起來。 */
export function summarizeNreByPhase(
  phases: { id: string; name: string }[],
  lines: { phaseId: string | null; category: NreCategoryKey; amount: number }[]
): NreProjectSummary {
  const zero = () => Object.fromEntries(NRE_CATEGORIES.map((c) => [c, 0])) as Record<NreCategoryKey, number>;
  const rows = phases.map((p) => ({ phaseId: p.id, phaseName: p.name, byCategory: zero(), total: 0 }));
  const byPhase = new Map(rows.map((r) => [r.phaseId, r]));
  const projectWide = { byCategory: zero(), total: 0 };
  const byCategory = zero();
  let total = 0;
  for (const line of lines) {
    const target = line.phaseId === null ? projectWide : byPhase.get(line.phaseId);
    if (!target) continue;
    target.byCategory[line.category] += line.amount;
    target.total += line.amount;
    byCategory[line.category] += line.amount;
    total += line.amount;
  }
  return { rows, projectWide, byCategory, total };
}

export type NreSummary = {
  byCategory: Record<NreCategoryKey, { count: number; total: number }>;
  count: number;
  total: number;
};

export function summarizeNre(lines: { category: NreCategoryKey; amount: number }[]): NreSummary {
  const byCategory = Object.fromEntries(NRE_CATEGORIES.map((c) => [c, { count: 0, total: 0 }])) as NreSummary["byCategory"];
  let total = 0;
  for (const line of lines) {
    byCategory[line.category].count += 1;
    byCategory[line.category].total += line.amount;
    total += line.amount;
  }
  return { byCategory, count: lines.length, total };
}

/** 資料庫裡已經存在的一列(匯入比對用)。 */
export type NreExistingLine = {
  id: string;
  category: NreCategoryKey;
  phaseId: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string;
  basis: string;
  vendor: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  /** 已經選的子項與會計科目(匯入比對用;沒給就當沒有)。 */
  subItemId?: string | null;
  subject?: string;
};

/** 兩邊的內容(算好的金額、去掉頭尾空白之後)是不是完全一樣。 */
export function sameNreContent(input: NreLineInput, line: NreExistingLine): boolean {
  return (
    input.description.trim() === line.description &&
    input.basis.trim() === line.basis &&
    input.vendor.trim() === line.vendor &&
    input.quantity === line.quantity &&
    (input.unitPrice === null ? null : Math.round(input.unitPrice)) === line.unitPrice &&
    resolveNreAmount(input) === line.amount &&
    input.note.trim() === line.note &&
    input.phaseId === line.phaseId &&
    input.startDate === line.startDate &&
    input.endDate === line.endDate &&
    // 子項、會計科目:匯入的檔案沒有這兩欄(input 是 undefined)就當沒變。
    (input.subItemId === undefined || input.subItemId === (line.subItemId ?? null)) &&
    (input.subject === undefined || (input.subject ?? "").trim() === (line.subject ?? ""))
  );
}

/** 這一列改了哪些欄位,寫成一句話,給匯入前的確認用。 */
export function describeNreChange(
  before: NreExistingLine,
  input: NreLineInput,
  /** 階段的名字(範圍欄位用);沒給就不說範圍改了什麼名字。 */
  phaseName: (phaseId: string | null) => string = (id) => (id === null ? WHOLE_PROJECT_LABEL : id),
  /** 子項的名字(子項欄位用);沒給就寫 id。 */
  subItemName: (subItemId: string | null) => string = (id) => id ?? "(空白)"
): string {
  const money = (n: number) => Math.round(n).toLocaleString("zh-TW");
  const text = (s: string) => (s === "" ? "(空白)" : s);
  const num = (n: number | null) => (n === null ? "(空白)" : String(n));
  const parts: string[] = [];
  if (input.phaseId !== before.phaseId) parts.push(`範圍 ${phaseName(before.phaseId)} → ${phaseName(input.phaseId)}`);
  if (input.startDate !== before.startDate || input.endDate !== before.endDate) {
    const range = (a: string | null, b: string | null) => formatDateRange(a, b) || "(空白)";
    parts.push(`時間範圍 ${range(before.startDate, before.endDate)} → ${range(input.startDate, input.endDate)}`);
  }
  if (input.basis.trim() !== before.basis) parts.push(`估算基礎 ${text(before.basis)} → ${text(input.basis.trim())}`);
  if (input.vendor.trim() !== before.vendor) parts.push(`廠商 / 人員 ${text(before.vendor)} → ${text(input.vendor.trim())}`);
  if (input.quantity !== before.quantity) parts.push(`數量 ${num(before.quantity)} → ${num(input.quantity)}`);
  const price = input.unitPrice === null ? null : Math.round(input.unitPrice);
  if (price !== before.unitPrice) parts.push(`單價 ${num(before.unitPrice)} → ${num(price)}`);
  const amount = resolveNreAmount(input);
  if (amount !== before.amount) parts.push(`金額 ${money(before.amount)} → ${money(amount)}`);
  if (input.note.trim() !== before.note) parts.push(`備註 ${text(before.note)} → ${text(input.note.trim())}`);
  if (input.subItemId !== undefined && input.subItemId !== (before.subItemId ?? null)) {
    parts.push(`子項 ${before.subItemId ? subItemName(before.subItemId) : "(空白)"} → ${input.subItemId ? subItemName(input.subItemId) : "(空白)"}`);
  }
  if (input.subject !== undefined && (input.subject ?? "").trim() !== (before.subject ?? "")) {
    parts.push(`會計科目 ${text(before.subject ?? "")} → ${text((input.subject ?? "").trim())}`);
  }
  return parts.join("、");
}

export type NreImportPlan = {
  creates: NreLineInput[];
  updates: { id: string; before: NreExistingLine; input: NreLineInput }[];
  /** 內容跟現有的完全一樣,不用動。 */
  unchanged: number;
  /** 報價單裡有、但這份 Excel 完全沒提到的——刻意不刪(Excel 裡隱藏或漏掉一列,不該把談好的數字沖掉)。 */
  untouched: NreExistingLine[];
};

/**
 * 匯入的比對:同一類別、同一個範圍、同一個細項說明就是同一列——在 Excel 裡改金額、備註之後匯回來,是更新那一列,不是多一列。
 * 同一類別裡有好幾列細項說明一樣時,依先後順序一對一對應;對不到的 Excel 列是新增,
 * 報價單裡沒被對到的列維持原樣。
 */
export function planNreImport(existing: NreExistingLine[], incoming: NreLineInput[]): NreImportPlan {
  // 同一類別、同一個範圍(階段或整個專案)、同一個細項說明才是同一列——同名的委託項目掛在不同階段是兩筆。
  const keyOf = (category: string, phaseId: string | null, description: string) =>
    `${category}\u0000${phaseId ?? ""}\u0000${description.trim()}`;
  const pool = new Map<string, NreExistingLine[]>();
  for (const line of existing) {
    const key = keyOf(line.category, line.phaseId, line.description);
    pool.set(key, [...(pool.get(key) ?? []), line]);
  }
  const matched = new Set<string>();
  const creates: NreLineInput[] = [];
  const updates: NreImportPlan["updates"] = [];
  let unchanged = 0;
  for (const input of incoming) {
    const candidates = pool.get(keyOf(input.category, input.phaseId, input.description));
    const hit = candidates?.shift();
    if (!hit) {
      creates.push(input);
      continue;
    }
    matched.add(hit.id);
    if (sameNreContent(input, hit)) unchanged++;
    else updates.push({ id: hit.id, before: hit, input });
  }
  return { creates, updates, unchanged, untouched: existing.filter((l) => !matched.has(l.id)) };
}

/** 輸入框的文字轉數字:空白是 null;逗號、空白可以有;不是數字回 NaN。 */
export function parseNumberField(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "");
  if (cleaned === "") return null;
  return Number(cleaned);
}

export type NreApplyPlan = {
  /** 會加進核准預算的類別:改之前、改之後的金額,以及這次帶入的金額(= 還沒帶入的那幾筆報價的合計)。 */
  apply: { category: CostCategory; before: number; after: number; added: number }[];
  /** 報價有金額、但不能帶入的類別與原因(這一格是別的來源算出來的)。 */
  skipped: { category: CostCategory; reason: string }[];
};

/**
 * 把 NRE 報價單「還沒帶入」的列帶入階段預算的核准預算:每一筆各自帶入,金額**加進**那一類的核准預算
 * (不是整類改成報價,所以手填的、或已經帶入的其他筆都留著);取消帶入再減回來(planNreUnapply)。
 * 人力有人力規劃表算、材料有樣機 BOM 算的階段,那一格是算出來的,帶入會被下一次重算蓋掉,所以略過並說明原因,
 * 報價仍留在「NRE 報價」欄供對照。unappliedByCategory 是各類「還沒帶入」的報價合計;0 以下的不處理。
 */
export function planNreApply(input: {
  unappliedByCategory: Partial<Record<CostCategory, number>>;
  budgetByCategory: Partial<Record<CostCategory, number>>;
  labourFromPlan: boolean;
  materialFromBom: boolean;
}): NreApplyPlan {
  const plan: NreApplyPlan = { apply: [], skipped: [] };
  const seen = new Set<CostCategory>();
  for (const key of NRE_CATEGORIES) {
    const category = NRE_COST_CATEGORY[key];
    if (seen.has(category)) continue;
    seen.add(category);
    const added = Math.round(input.unappliedByCategory[category] ?? 0);
    if (added <= 0) continue;
    const before = input.budgetByCategory[category] ?? 0;
    if (category === "LABOUR" && input.labourFromPlan) {
      plan.skipped.push({ category, reason: "人力預算由人力規劃表計算" });
    } else if (category === "MATERIAL" && input.materialFromBom) {
      plan.skipped.push({ category, reason: "材料預算由樣機 BOM 計算" });
    } else {
      plan.apply.push({ category, before, after: before + added, added });
    }
  }
  return plan;
}

/** 取消帶入:把當初帶入的金額從核准預算減回來(不會減到負的)。appliedByCategory 是各類「已帶入」的金額(帶入當下存下來的)。 */
export function planNreUnapply(input: {
  appliedByCategory: Partial<Record<CostCategory, number>>;
  budgetByCategory: Partial<Record<CostCategory, number>>;
}): { category: CostCategory; before: number; after: number; removed: number }[] {
  const out: { category: CostCategory; before: number; after: number; removed: number }[] = [];
  const seen = new Set<CostCategory>();
  for (const key of NRE_CATEGORIES) {
    const category = NRE_COST_CATEGORY[key];
    if (seen.has(category)) continue;
    seen.add(category);
    const removed = Math.round(input.appliedByCategory[category] ?? 0);
    if (removed <= 0) continue;
    const before = input.budgetByCategory[category] ?? 0;
    out.push({ category, before, after: Math.max(0, before - removed), removed });
  }
  return out;
}

/**
 * Excel 匯入時,「子項」欄寫的名字對到哪一個子項。會計科目不同、同名的子項是不同的項目,所以:
 *  - 列上有寫會計科目:只認掛在那個科目底下的同名子項;
 *  - 沒寫(沒有那一欄,或空白):只有「這一類裡同名的剛好一個」才認;好幾個就不猜。
 * subject 是 undefined = 檔案沒有會計科目欄;"" = 有欄位但沒填(先找沒掛科目的那一個)。
 */
export function matchImportSubItem<T extends { category: string; name: string; subject: string | null }>(
  subItems: T[],
  category: string,
  name: string,
  subject: string | undefined
): { sub: T } | { problem: "missing" | "ambiguous" } {
  const sameName = subItems.filter((s) => s.category === category && s.name === name);
  if (subject !== undefined) {
    const exact = sameName.find((s) => (s.subject ?? "") === subject);
    if (exact) return { sub: exact };
    if (subject !== "") return { problem: "missing" };
  }
  if (sameName.length === 1) return { sub: sameName[0] };
  return { problem: sameName.length === 0 ? "missing" : "ambiguous" };
}
