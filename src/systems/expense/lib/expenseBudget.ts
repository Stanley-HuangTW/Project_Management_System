/**
 * 第 1 階段「專案預算申請單」的內容:把專案管理系統裡 NRE 報價、人力表人力估算、BOM 材料估算,跟目前已核准的預算比,
 * 列出「這次要申請多少」。純函式,不碰資料庫(讀資料與帶入預算在 expenseBudgetServer / actions)。
 *
 * 每一列:來源、階段、類別、說明、金額(現在的)、previous(之前已經核准的),申請的增減 = 金額 − previous。
 * 增減是 0 的列不列。NRE 列只有金額改了或還沒帶入的才列;人力 / BOM 估算列是估算跟已核準的不一樣才列。
 */
import { NRE_COST_CATEGORY, NRE_LABELS, type NreCategoryKey } from "@/lib/nre";
import { PLAN_NOTE } from "@/lib/budgetApproval";
import type { CostCategory } from "@prisma/client";

export type BudgetLineSource = "NRE" | "LABOUR" | "MATERIAL" | "MANUAL";

/** 預算申請單可以手動設定的類別:NRE、人力表、BOM 都沒有的「出差費用」與「物料設備-測試」。 */
export const MANUAL_BUDGET_CATEGORIES = ["TRAVEL", "OTHER"] as const;
export type ManualBudgetCategory = (typeof MANUAL_BUDGET_CATEGORIES)[number];
export const MANUAL_BUDGET_LABELS: Record<ManualBudgetCategory, string> = { TRAVEL: "I05 出差費用", OTHER: "I02 物料設備-測試" };

/** 這次清單裡的 NRE 報價在這一格(階段 × 手動類別)的增減:核准時跟手動設定的金額相加,畫面上要讓申請人看到。 */
export function nreDeltaFor(lines: BudgetLine[], phaseId: string, category: ManualBudgetCategory): number {
  const code = MANUAL_BUDGET_LABELS[category].split(" ")[0];
  return budgetLinesTotal(lines.filter((l) => l.source === "NRE" && l.phaseId === phaseId && l.label.startsWith(`${code} `)));
}

/** 手動設定列的標籤屬於哪一類。只比名稱、不比前面的代碼:改代碼之前送出、還在簽核的單(「E 出差費用」)也要認得。 */
export function manualCategoryOfLabel(label: string): ManualBudgetCategory | null {
  const bare = (l: string) => l.slice(l.indexOf(" ") + 1);
  return MANUAL_BUDGET_CATEGORIES.find((c) => bare(MANUAL_BUDGET_LABELS[c]) === bare(label)) ?? null;
}

/** 手動設定的一格:某階段某類別目前的核准預算。 */
export type ManualCell = { phaseId: string; phaseName: string; category: ManualBudgetCategory; current: number };
/** 申請人想把某階段某類別的核准預算設成多少(amount = 設定後的金額,不是增減)。 */
export type ManualInput = { phaseId: string; category: string; amount: number; description?: string };

/**
 * 把手動設定的輸入變成預算申請單的列:金額跟目前核准的一樣的不列;金額要是大於等於 0 的整數、階段要在這個專案、類別只能是差旅或其他。
 * 回傳列或錯誤說明。
 */
export function buildManualLines(inputs: ManualInput[], cells: ManualCell[]): { lines: BudgetLine[] } | { error: string } {
  const lines: BudgetLine[] = [];
  const seen = new Set<string>();
  for (const i of inputs) {
    const cell = cells.find((c) => c.phaseId === i.phaseId && c.category === i.category);
    if (!cell) return { error: "手動設定的階段或類別不對(只能設定這個專案階段的出差費用與物料設備-測試)" };
    if (!Number.isInteger(i.amount) || i.amount < 0 || i.amount > 1_000_000_000) return { error: `「${cell.phaseName} · ${MANUAL_BUDGET_LABELS[cell.category]}」的金額要是大於等於 0 的整數(台幣,元)` };
    const key = `${i.phaseId}|${i.category}`;
    if (seen.has(key)) return { error: "同一個階段的同一個類別只能設定一次" };
    seen.add(key);
    if (i.amount === cell.current) continue;
    lines.push({
      source: "MANUAL",
      nreLineId: null,
      phaseId: cell.phaseId,
      phaseName: cell.phaseName,
      label: MANUAL_BUDGET_LABELS[cell.category],
      description: (i.description ?? "").trim().slice(0, 200) || "手動設定預算",
      vendor: null,
      amount: i.amount,
      previous: cell.current,
    });
  }
  return { lines };
}

export type BudgetLine = {
  source: BudgetLineSource;
  /** NRE 列的報價 id;估算列是 null。 */
  nreLineId: string | null;
  phaseId: string;
  phaseName: string;
  /** 畫面上的類別:「I01 樣機製作」「I06 人力表人力」…(I01–I06 對應費用申請的類別)。 */
  label: string;
  description: string;
  vendor: string | null;
  /** 現在的金額(送出當下)。 */
  amount: number;
  /** 之前已經核准、帶入預算的金額。 */
  previous: number;
  /** NRE 列:報價單上的子項(費用內容說明)與會計科目「代碼 名稱」;沒有就是 undefined。 */
  subItemName?: string;
  subject?: string;
  /** 人力那一列底下的明細:這個階段各單位的人月與費用(給簽核的人看,金額加起來等於這一列的金額)。 */
  details?: { label: string; personMonths: number; amount: number }[];
};

/** 人力表算出來的「階段 × 單位」人月與金額(專案管理系統的 labourBreakdownForBoard)。 */
export type LabourBreakdownInput = { phaseId: string; disciplineName: string; personMonths: number; amount: number }[];

export type BudgetBuildInput = {
  phases: { id: string; name: string }[];
  nreLines: { id: string; phaseId: string | null; category: NreCategoryKey; description: string; vendor: string | null; amount: number; appliedAmount: number | null; subject?: string | null; subItemName?: string | null }[];
  /** 各階段的人力 / 材料估算。 */
  estimates: { phaseId: string; category: string; amount: number }[];
  /** 目前的核准預算。 */
  budgets: { phaseId: string; category: string; amount: number; note: string | null }[];
  /** 人力表各階段各單位的人月與金額:有給,人力估算那一列就附上明細。 */
  labourBreakdown?: LabourBreakdownInput;
};

/** NRE 報價單類別 → 費用申請的類別代碼。用 Record<string, string>:專案管理新增類別(EQUIPMENT、TRAVEL)前後的型別都能過。 */
const NRE_CODE: Record<string, string> = { PROTOTYPE: "I01", EQUIPMENT: "I02", TOOLING: "I03", COMMISSIONED: "I04", CERTIFICATION: "I04", TRAVEL: "I05", LABOUR: "I06" };

export const lineDelta = (l: Pick<BudgetLine, "amount" | "previous">): number => l.amount - l.previous;
export const budgetLinesTotal = (lines: BudgetLine[]): number => lines.reduce((t, l) => t + lineDelta(l), 0);

export function buildBudgetLines(input: BudgetBuildInput): { lines: BudgetLine[]; skipped: { description: string; reason: string }[] } {
  const phaseName = new Map(input.phases.map((p) => [p.id, p.name]));
  const lines: BudgetLine[] = [];
  const skipped: { description: string; reason: string }[] = [];

  for (const n of input.nreLines) {
    const previous = n.appliedAmount ?? 0;
    if (n.amount === previous) continue;
    if (!n.phaseId || !phaseName.has(n.phaseId)) {
      skipped.push({ description: n.description, reason: "涵蓋整個專案、沒有指定階段,沒辦法帶入單一階段的預算" });
      continue;
    }
    lines.push({
      source: "NRE",
      nreLineId: n.id,
      phaseId: n.phaseId,
      phaseName: phaseName.get(n.phaseId)!,
      label: `${NRE_CODE[n.category]} ${NRE_LABELS[n.category]}`,
      description: n.description,
      vendor: n.vendor,
      amount: n.amount,
      previous,
      ...(n.subItemName ? { subItemName: n.subItemName } : {}),
      ...(n.subject ? { subject: n.subject } : {}),
    });
  }

  // 人力 / BOM 估算:核准預算 = 估算 + 已帶入的 NRE 報價(見專案管理的 applyApprovedBudget),所以已核準的估算 = 核准預算 − 已帶入的報價。
  const appliedNre = (phaseId: string, category: CostCategory) =>
    input.nreLines.filter((n) => n.phaseId === phaseId && NRE_COST_CATEGORY[n.category] === category).reduce((t, n) => t + (n.appliedAmount ?? 0), 0);
  for (const [source, category, label, what] of [
    ["LABOUR", "LABOUR", "I06 人力表人力", "各職能的人力估算(人力表)"],
    ["MATERIAL", "MATERIAL", "I01 BOM 材料", "樣機材料估算(樣機 BOM)"],
  ] as const) {
    for (const e of input.estimates.filter((x) => x.category === category)) {
      const name = phaseName.get(e.phaseId);
      if (!name) continue;
      const budget = input.budgets.find((b) => b.phaseId === e.phaseId && b.category === category);
      const previous = budget && budget.note === PLAN_NOTE[category] ? Math.max(0, budget.amount - appliedNre(e.phaseId, category)) : 0;
      if (e.amount === previous) continue;
      const details =
        source === "LABOUR" && input.labourBreakdown
          ? input.labourBreakdown.filter((d) => d.phaseId === e.phaseId).map((d) => ({ label: d.disciplineName, personMonths: d.personMonths, amount: d.amount }))
          : [];
      lines.push({ source, nreLineId: null, phaseId: e.phaseId, phaseName: name, label, description: what, vendor: null, amount: e.amount, previous, ...(details.length > 0 ? { details } : {}) });
    }
  }

  const order = new Map(input.phases.map((p, i) => [p.id, i]));
  lines.sort((a, b) => (order.get(a.phaseId) ?? 0) - (order.get(b.phaseId) ?? 0) || a.label.localeCompare(b.label, "zh-Hant"));
  return { lines, skipped };
}

/** 整理從資料庫讀回來的快照:格式不對的列丟掉。 */
export function normalizeBudgetLines(input: unknown): BudgetLine[] {
  if (!Array.isArray(input)) return [];
  const out: BudgetLine[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    if ((o.source !== "NRE" && o.source !== "LABOUR" && o.source !== "MATERIAL" && o.source !== "MANUAL") || typeof o.phaseId !== "string" || typeof o.amount !== "number" || typeof o.previous !== "number") continue;
    out.push({
      source: o.source,
      nreLineId: typeof o.nreLineId === "string" ? o.nreLineId : null,
      phaseId: o.phaseId,
      phaseName: typeof o.phaseName === "string" ? o.phaseName : "",
      label: typeof o.label === "string" ? o.label : "",
      description: typeof o.description === "string" ? o.description : "",
      vendor: typeof o.vendor === "string" ? o.vendor : null,
      amount: o.amount,
      previous: o.previous,
      ...(typeof o.subItemName === "string" && o.subItemName ? { subItemName: o.subItemName } : {}),
      ...(typeof o.subject === "string" && o.subject ? { subject: o.subject } : {}),
      ...(Array.isArray(o.details)
        ? {
            details: o.details.flatMap((d) => {
              const x = d as Record<string, unknown>;
              return typeof x.label === "string" && typeof x.personMonths === "number" && typeof x.amount === "number" ? [{ label: x.label, personMonths: x.personMonths, amount: x.amount }] : [];
            }),
          }
        : {}),
    });
  }
  return out;
}

const keyOf = (l: BudgetLine) => `${l.source}|${l.nreLineId ?? l.phaseId}`;

/**
 * 核准時,送出當下的快照跟現況要一樣(NRE 報價或估算在簽核期間被改了,老闆同意的就不是現在要帶入的):
 * 不一樣就回說明,要申請人重新送出;一樣回 null。
 */
export function budgetSnapshotProblem(snapshotAll: BudgetLine[], live: BudgetLine[]): string | null {
  // 手動設定的列不在「現況」(自動列)裡,另外用 manualSnapshotProblem 比對。
  const snapshot = snapshotAll.filter((l) => l.source !== "MANUAL");
  const a = new Map(snapshot.map((l) => [keyOf(l), l]));
  const b = new Map(live.map((l) => [keyOf(l), l]));
  for (const [k, l] of a) {
    const now = b.get(k);
    if (!now) return `「${l.phaseName} · ${l.label} · ${l.description}」在送出之後已經變動(或已被帶入),請申請人重新送出`;
    if (now.amount !== l.amount || now.previous !== l.previous) return `「${l.phaseName} · ${l.label} · ${l.description}」的金額在送出之後變動了(${l.amount.toLocaleString("zh-TW")} → ${now.amount.toLocaleString("zh-TW")}),請申請人重新送出`;
  }
  for (const [k, l] of b) {
    if (!a.has(k)) return `送出之後多了「${l.phaseName} · ${l.label} · ${l.description}」的變動,請申請人重新送出`;
  }
  return null;
}

/** 手動設定的列,核准時目前的核准預算還要跟送出時的「之前已核准」一樣,不一樣就請重新送出。 */
export function manualSnapshotProblem(snapshot: BudgetLine[], cells: ManualCell[]): string | null {
  for (const l of snapshot.filter((x) => x.source === "MANUAL")) {
    const cell = cells.find((c) => c.phaseId === l.phaseId && c.category === manualCategoryOfLabel(l.label));
    if (!cell || cell.current !== l.previous) return `「${l.phaseName} · ${l.label}」的核准預算在送出之後變動了,請申請人重新送出`;
  }
  return null;
}

export const formatBudgetNumber = (n: number): string => `EB-${String(n).padStart(4, "0")}`;
