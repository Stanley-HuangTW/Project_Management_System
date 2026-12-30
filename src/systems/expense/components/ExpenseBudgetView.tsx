import { budgetLinesTotal, lineDelta, type BudgetLine } from "@/systems/expense/lib/expenseBudget";
import { money } from "@/systems/expense/components/expenseUi";

const SOURCE_LABELS: Record<BudgetLine["source"], string> = { NRE: "NRE 報價單", LABOUR: "人力表", MATERIAL: "樣機 BOM", MANUAL: "手動設定", ADDITION: "追加" };

/** 預算申請單的明細表:依階段分組,每列來源、類別、說明、現在的金額、之前已核准的、這次增減;最後合計。 */
export function BudgetLinesTable({ lines }: { lines: BudgetLine[] }) {
  const phases: { phaseId: string; name: string; rows: BudgetLine[] }[] = [];
  for (const l of lines) {
    let g = phases.find((p) => p.phaseId === l.phaseId);
    if (!g) phases.push((g = { phaseId: l.phaseId, name: l.phaseName, rows: [] }));
    g.rows.push(l);
  }
  const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("zh-TW")}`;
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900" data-budget-lines>
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
          <tr>
            <th className="px-3 py-2 text-left font-medium">類別</th>
            <th className="px-3 py-2 text-left font-medium">說明</th>
            <th className="px-3 py-2 text-left font-medium">來源</th>
            <th className="px-3 py-2 text-right font-medium">金額</th>
            <th className="px-3 py-2 text-right font-medium">已核准</th>
            <th className="px-3 py-2 text-right font-medium">這次增減</th>
          </tr>
        </thead>
        {phases.map((g) => (
          <tbody key={g.phaseId} className="divide-y divide-neutral-100 dark:divide-neutral-700" data-budget-phase={g.name}>
            <tr className="bg-neutral-50/70 dark:bg-neutral-800/50">
              <td colSpan={5} className="px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                {g.name}
              </td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">{signed(budgetLinesTotal(g.rows))}</td>
            </tr>
            {g.rows.flatMap((l, i) => [
              <tr key={i}>
                <td className="whitespace-nowrap px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{l.label}</td>
                <td className="px-3 py-1.5 text-neutral-900 dark:text-neutral-100">
                  {l.description}
                  {l.vendor && <span className="ml-1 text-xs text-neutral-400">({l.vendor})</span>}
                  {(l.subItemName || l.subject) && (
                    <span className="mt-0.5 block text-[11px] text-neutral-400 dark:text-neutral-500" data-budget-line-subject>
                      {[l.subItemName, l.subject].filter(Boolean).join(" · ")}
                    </span>
                  )}
                  {l.source === "ADDITION" && (
                    <span className="mt-0.5 block text-xs text-neutral-500 dark:text-neutral-400" data-budget-addition-info>
                      原因:{l.reason}
                      <span className="block tabular-nums">原核准 {money(l.cellBefore ?? 0)} → 追加後 {money((l.cellBefore ?? 0) + l.amount)}</span>
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-xs text-neutral-500 dark:text-neutral-400">{SOURCE_LABELS[l.source]}</td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{money(l.amount)}</td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-neutral-500 dark:text-neutral-400">{l.previous === 0 ? "—" : money(l.previous)}</td>
                <td className={`whitespace-nowrap px-3 py-1.5 text-right tabular-nums font-medium ${lineDelta(l) < 0 ? "text-green-700 dark:text-green-400" : "text-neutral-900 dark:text-neutral-100"}`}>{signed(lineDelta(l))}</td>
              </tr>,
              ...(l.details ?? []).map((d, k) => (
                <tr key={`${i}-${k}`} className="text-xs text-neutral-500 dark:text-neutral-400" data-budget-detail>
                  <td />
                  <td className="py-1 pl-6 pr-3">
                    {d.label}
                    <span className="ml-2 tabular-nums">{d.personMonths.toLocaleString("zh-TW")} 人月</span>
                  </td>
                  <td />
                  <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{money(d.amount)}</td>
                  <td colSpan={2} />
                </tr>
              )),
            ])}
          </tbody>
        ))}
        <tfoot className="bg-neutral-50 text-sm font-medium dark:bg-neutral-800">
          <tr>
            <td colSpan={5} className="px-3 py-2">
              合計(這次帶入核准預算的增減)
            </td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums" data-budget-total>
              {signed(budgetLinesTotal(lines))} 元
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
