/** DFM / DFR 追溯表與制度化閘門的放行條件。純函式,畫面與伺服器共用。 */

export type TraceStatusValue = "OPEN" | "IN_PROGRESS" | "CLOSED";

export const TRACE_STATUS_LABELS: Record<TraceStatusValue, string> = { OPEN: "未開始", IN_PROGRESS: "進行中", CLOSED: "已結案" };

/** 文字欄,照追溯的順序。 */
export const TRACE_TEXT_FIELDS = [
  { key: "requirement", label: "需求 / 風險" },
  { key: "failureMode", label: "失效模式" },
  { key: "countermeasure", label: "設計對策" },
  { key: "verification", label: "驗證方法" },
  { key: "acceptance", label: "允收標準" },
] as const;

export type TraceTextKey = (typeof TRACE_TEXT_FIELDS)[number]["key"];

export type TraceLike = Record<TraceTextKey, string> & { ownerId: string | null; gateId: string | null; status: TraceStatusValue };

/** 這一列哪幾格還空著(任何一格空白就是潛在漏項)。 */
export function traceMissing(row: TraceLike): string[] {
  const missing: string[] = TRACE_TEXT_FIELDS.filter((f) => !row[f.key].trim()).map((f) => f.label);
  if (!row.ownerId) missing.push("負責人");
  if (!row.gateId) missing.push("關卡");
  return missing;
}

/** 綁在某一關的列:沒填齊或未結案,那一關不能放行。 */
export function traceBlockers(rows: TraceLike[]): string[] {
  const incomplete = rows.filter((r) => traceMissing(r).length > 0).length;
  const open = rows.filter((r) => r.status !== "CLOSED").length;
  const out: string[] = [];
  if (incomplete) out.push(`追溯表有 ${incomplete} 列沒填齊`);
  if (open) out.push(`追溯表有 ${open} 列未結案`);
  return out;
}

/** 制度化閘門:還沒達成的選填條件不能默默帶到下一階段,要有負責人(風險接受人)和期限。 */
export function carryOverBlockers(criteria: { required: boolean; met: boolean; ownerId: string | null; dueDate: string | null }[]): string[] {
  const loose = criteria.filter((c) => !c.required && !c.met && (!c.ownerId || !c.dueDate)).length;
  return loose ? [`${loose} 項未結的選填條件沒有指定負責人(風險接受人)和期限`] : [];
}
