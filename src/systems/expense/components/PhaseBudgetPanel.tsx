import { money } from "@/systems/expense/components/expenseUi";
import type { PhaseBudgetCheck } from "@/systems/expense/lib/expensePhaseBudget";

/**
 * 預算對照:這個預算階段、這個費用類別的核准預算、已核准・尚未發生、已發生,加上這張申請的預估,還剩多少。
 * 超過核准預算標紅提醒(只提醒,不擋送出)。申請表單與申請單頁共用。
 * 超過、而且看的人可以提追加(addHref)時,多一個「申請追加預算」;還在填表單時開新分頁,填到一半的不會不見。
 */
export function PhaseBudgetPanel({
  phaseName,
  categoryLabel,
  check,
  warning,
  linked,
  thisLabel = "這張預估",
  addHref,
  newTab,
}: {
  phaseName: string;
  categoryLabel: string;
  check: PhaseBudgetCheck;
  warning: string | null;
  linked: boolean;
  thisLabel?: string;
  addHref?: string | null;
  newTab?: boolean;
}) {
  const cell = (label: string, value: string, tone = "") => (
    <div className="min-w-[7rem]">
      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className={`text-sm font-medium tabular-nums ${tone}`}>{value}</div>
    </div>
  );
  return (
    <div
      className={`rounded-md border px-3 py-2 ${check.over ? "border-red-300 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20" : "border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800/50"}`}
      data-phase-budget
      data-phase-budget-over={check.over ? "true" : "false"}
    >
      <p className="mb-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200">
        預算對照 · {phaseName} · {categoryLabel}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {cell("核准預算", check.noBudget ? "—" : money(check.budget))}
        {cell("已核准・尚未發生", money(check.committed))}
        {cell("已發生", money(check.spent))}
        {check.thisAmount > 0 && cell(thisLabel, money(check.thisAmount))}
        {cell("剩餘", check.noBudget && !check.over ? "—" : money(check.remaining), check.over ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400")}
      </div>
      {warning && (
        <p className="mt-1.5 text-xs text-red-700 dark:text-red-300" data-phase-budget-warning>
          ⚠ {warning}(只是提醒,仍可送出;簽核的人看得到)
        </p>
      )}
      {check.over && addHref && (
        <a href={addHref} {...(newTab ? { target: "_blank", rel: "noreferrer" } : {})} className="mt-2 inline-block rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:bg-neutral-900 dark:text-red-300" data-budget-add>
          申請追加預算{newTab ? "(開新分頁)" : ""}
        </a>
      )}
      {!linked && <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">這個預算階段還沒對應到看板上的工作項,實際花費與已核准・尚未發生歸不到這個階段(只有核准預算)。請在專案管理系統的預算頁把階段對應到工作項。</p>}
    </div>
  );
}
