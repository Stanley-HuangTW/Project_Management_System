import type { CostCategory } from "@prisma/client";
import { CATEGORY_ROWS } from "./budget";

/** 預算頁浮窗的分組。BreakdownList 把「相鄰、同一個 group」的列併成一組,所以先排好再交給它。 */

export const NO_SUB_ITEM_LABEL = "未指定子項";

/** 這幾個類別在「各類別」表上的那一列叫什麼(委外設計、委外認證都是「I04 委外與認證」)。 */
export function categoryRowLabel(category: CostCategory): string {
  return CATEGORY_ROWS.find((r) => r.categories.includes(category))?.label ?? category;
}

/**
 * 同一個 group 的列排在一起,組的先後照第一次出現。
 * 沒分組、名稱就是某一組(階段)名稱的列(那個階段只有手填的核准預算)併進那一組,名稱改寫它的來源。
 */
export function keepGroupsTogether<T extends { group: string | null; label: string; detail: string | null }>(rows: T[]): T[] {
  const groups = new Set(rows.map((r) => r.group));
  const folded = rows.map((r) => (r.group === null && groups.has(r.label) ? { ...r, group: r.label, label: r.detail ?? r.label, detail: null } : r));
  const first = new Map<string | null, number>();
  folded.forEach((r, i) => {
    if (!first.has(r.group)) first.set(r.group, i);
  });
  return [...folded].sort((a, b) => first.get(a.group)! - first.get(b.group)!);
}

/**
 * 報價列改用「子項」分組:照系統設定裡子項的順序,沒指定子項的放最後。
 * 原本拿來分組的階段名稱併到細項名稱前面。
 */
export function groupBySubItem<T extends { group: string | null; label: string; subItem?: string | null; subItemOrder?: number | null }>(rows: T[]): T[] {
  const rank = (r: T) => (r.subItem ? (r.subItemOrder ?? 0) : Number.MAX_SAFE_INTEGER);
  return [...rows]
    .sort((a, b) => rank(a) - rank(b) || (a.subItem ?? "").localeCompare(b.subItem ?? "", "zh-TW"))
    .map((r) => ({ ...r, group: r.subItem || NO_SUB_ITEM_LABEL, label: r.group ? `${r.group}・${r.label}` : r.label }));
}
