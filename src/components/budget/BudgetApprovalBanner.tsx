"use client";

import { ShieldCheck } from "lucide-react";
import { formatMoney } from "@/lib/cost";
import { APPROVAL_LABEL, type ApprovalCategory } from "@/lib/budgetApproval";
import type { BudgetApprovalState } from "@/lib/actions/budgetApproval";

/**
 * 人力、材料預算是 DM 估的(人力規劃表、樣機 BOM),總經理核準之後才變成核准預算。
 * 這張橫幅列出「估算跟核准預算不一樣、還在等核準」的項目;預算核準人在這裡按核準。
 * 人力是整個專案一次,材料是一個階段一次。
 */
export function BudgetApprovalBanner({
  approval,
  busy,
  onApprove,
}: {
  approval: BudgetApprovalState;
  busy: boolean;
  onApprove: (category: ApprovalCategory, phaseId?: string) => void;
}) {
  const pending = approval.rows.filter((r) => r.pending);
  if (pending.length === 0) return null;

  const labour = pending.filter((r) => r.category === "LABOUR");
  const material = pending.filter((r) => r.category === "MATERIAL");
  const labourEstimate = labour.reduce((t, r) => t + r.estimate, 0);
  const labourApproved = labour.reduce((t, r) => t + r.approved, 0);

  return (
    <div
      data-budget-approval-banner
      className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <div className="flex items-start gap-2">
        <ShieldCheck size={15} className="mt-0.5 shrink-0" />
        <p>
          <b>有預算等總經理核準</b>——人力、材料預算是 DM 估出來的,核準之後才會變成核准預算;
          在那之前核准預算維持上次核準的數字。
          {!approval.canApprove && "(只有預算核準人可以核準。)"}
        </p>
      </div>

      {labour.length > 0 && (
        <div data-approval-labour className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-xs">
          <span>
            <b>人力</b>(整個專案一次):估算 {formatMoney(labourEstimate)} 元,目前核准 {formatMoney(labourApproved)} 元,差{" "}
            {formatMoney(labourEstimate - labourApproved)} 元;{labour.length} 個階段有變動
          </span>
          {approval.canApprove && (
            <button
              type="button"
              data-approve-labour
              disabled={busy}
              onClick={() => onApprove("LABOUR")}
              className="rounded-md bg-amber-600 px-2 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              核準人力預算
            </button>
          )}
        </div>
      )}

      {material.map((r) => (
        <div key={r.phaseId} data-approval-material={r.phaseId} className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-xs">
          <span>
            <b>{APPROVAL_LABEL.MATERIAL}・{r.phaseName}</b>(各階段各一次):估算 {formatMoney(r.estimate)} 元,目前核准 {formatMoney(r.approved)} 元,差{" "}
            {formatMoney(r.estimate - r.approved)} 元
          </span>
          {approval.canApprove && (
            <button
              type="button"
              data-approve-material={r.phaseId}
              disabled={busy}
              onClick={() => onApprove("MATERIAL", r.phaseId)}
              className="rounded-md bg-amber-600 px-2 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              核準這個階段的材料
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
