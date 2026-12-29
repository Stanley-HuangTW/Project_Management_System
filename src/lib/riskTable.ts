/**
 * 風險與議題清單的欄位排序與篩選。純函式;比對與排序的規則沿用 BOM 表的那一套(bomFilter.ts)。
 */
import type { RiskRow } from "@/lib/actions/risk";
import type { RiskStatus } from "@prisma/client";
import { isFilterActive, matchesFilter, sortedBy, type ColumnFilter, type FilterKind, type SortDir } from "@/lib/bomFilter";
import { riskEmv } from "@/lib/riskEmv";
import { RISK_STATUS_LABELS, riskKindLabel, riskScore } from "@/shared/lib/riskRegister";

type Column = {
  label: string;
  kind: FilterKind;
  /** 篩選比對的值;一格有多個值(審查人)就給陣列。 */
  value: (r: RiskRow) => unknown;
  /** 排序用的值,跟篩選不一樣時才給。 */
  sortValue?: (r: RiskRow) => unknown;
};

// 還沒解決的在前,已結案 / NAI 在後。
const STATUS_ORDER: RiskStatus[] = ["OPEN", "MITIGATING", "PENDING_REVIEW", "PENDING", "CLOSED", "NAI"];

export const RISK_COLUMNS = {
  kind: { label: "類型", kind: "values", value: (r) => riskKindLabel({ kind: r.kind, mantisId: r.mantis?.id ?? null }) },
  title: {
    label: "標題",
    kind: "text",
    value: (r) => [r.mantis ? `#${r.mantis.id}` : "", r.title, r.itemName ?? "", r.description ?? ""].join(" ").trim(),
    sortValue: (r) => r.title,
  },
  probability: { label: "機率", kind: "range", value: (r) => r.probability },
  impact: { label: "衝擊", kind: "range", value: (r) => r.impact },
  score: { label: "分數", kind: "range", value: (r) => riskScore(r.probability, r.impact) },
  cost: { label: "金額", kind: "range", value: (r) => r.costImpact },
  emv: { label: "EMV", kind: "range", value: (r) => riskEmv(r) },
  mitigation: { label: "對策與驗收標準", kind: "text", value: (r) => r.mitigation },
  owner: { label: "負責人", kind: "values", value: (r) => r.ownerName ?? "" },
  reviewers: {
    label: "審查人",
    kind: "values",
    value: (r) => r.reviewers.map((v) => v.name),
    sortValue: (r) => r.reviewers.map((v) => v.name).join("、"),
  },
  due: { label: "到期日", kind: "date", value: (r) => r.dueDate },
  status: {
    label: "狀態",
    kind: "values",
    value: (r) => RISK_STATUS_LABELS[r.status],
    // 照流程順序排,不照中文字排。
    sortValue: (r) => STATUS_ORDER.indexOf(r.status),
  },
} satisfies Record<string, Column>;

export type RiskColumnKey = keyof typeof RISK_COLUMNS;
export type RiskFilters = Partial<Record<RiskColumnKey, ColumnFilter>>;
export type RiskSort = { key: RiskColumnKey; dir: SortDir };

function matches(raw: unknown, f: ColumnFilter): boolean {
  if (!Array.isArray(raw)) return matchesFilter(raw, f);
  return (raw.length ? raw : [""]).some((v) => matchesFilter(v, f));
}

/** 各欄的條件同時成立;有指定排序就照它排(空白的排最後),沒有就維持傳進來的順序。 */
export function filterAndSortRisks(rows: RiskRow[], filters: RiskFilters, sort: RiskSort | null): RiskRow[] {
  const active = (Object.entries(filters) as [RiskColumnKey, ColumnFilter][]).filter(([, f]) => isFilterActive(f));
  const kept = rows.filter((r) => active.every(([key, f]) => matches(RISK_COLUMNS[key].value(r), f)));
  if (!sort) return kept;
  const column: Column = RISK_COLUMNS[sort.key];
  return sortedBy(kept, column.sortValue ?? column.value, sort.dir);
}

/** 挑值篩選的選項:這一欄現在出現過哪些值。 */
export function riskFilterOptions(rows: RiskRow[], key: RiskColumnKey): { value: string; label: string }[] {
  const column: Column = RISK_COLUMNS[key];
  const values = new Set<string>();
  for (const r of rows) {
    const raw = column.value(r);
    for (const v of Array.isArray(raw) ? (raw.length ? raw : [""]) : [raw]) values.add(String(v ?? "").trim());
  }
  return [...values]
    .sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "zh-Hant")))
    .map((v) => ({ value: v, label: v === "" ? "(空白)" : v }));
}
