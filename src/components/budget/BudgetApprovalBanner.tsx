"use client";

import { ShieldCheck } from "lucide-react";
import { formatMoney } from "@/lib/cost";
import { APPROVAL_LABEL } from "@/lib/budgetApproval";
import type { BudgetApprovalState } from "@/lib/actions/budgetApproval";

const requestNumber = (n: number) => `EB-${String(n).padStart(4, "0")}`;
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/**
 * 人力、材料預算是 DM 估的(人力規劃表、樣機 BOM),要經過費用申請的「專案預算申請單」簽核通過,才變成核准預算。
 * 這張橫幅:
 *  - 顯示這塊看板最近一張已核准、或簽核中的預算申請單(連到那張單);
 *  - 列出「估算跟核准預算不一樣、還沒核准」的項目,並連到開預算申請單的頁面。
 */
export function BudgetApprovalBanner({ approval }: { approval: BudgetApprovalState }) {
  const pending = approval.rows.filter((r) => r.pending);
  const { approvedRequest, pendingRequest } = approval;
  if (pending.length === 0 && !approvedRequest && !pendingRequest) return null;

  const labour = pending.filter((r) => r.category === "LABOUR");
  const material = pending.filter((r) => r.category === "MATERIAL");
  const labourEstimate = labour.reduce((t, r) => t + r.estimate, 0);
  const labourApproved = labour.reduce((t, r) => t + r.approved, 0);
  const applyHref = approval.boardId ? `/expense/budget/new?boardId=${approval.boardId}` : null;

  return (
    <div className="space-y-2">
      {approvedRequest && (
        <p data-budget-approved-request className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
          <ShieldCheck size={13} className="shrink-0 text-green-600" />
          <span>
            核准預算已由預算申請單{" "}
            <a href={`/expense/budget/${approvedRequest.id}`} className="font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">
              {requestNumber(approvedRequest.number)}
            </a>{" "}
            核准{approvedRequest.decidedAt ? `(${day(approvedRequest.decidedAt)})` : ""}。
          </span>
        </p>
      )}
      {pendingRequest && (
        <p data-budget-pending-request className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
          <ShieldCheck size={13} className="shrink-0 text-amber-600" />
          <span>
            預算申請單{" "}
            <a href={`/expense/budget/${pendingRequest.id}`} className="font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400">
              {requestNumber(pendingRequest.number)}
            </a>{" "}
            簽核中。
          </span>
        </p>
      )}
      {pending.length > 0 && (
        <div
          data-budget-approval-banner
          className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" />
              <p>
                <b>有預算還沒核准</b>——人力、材料預算是 DM 估出來的,要由 PMD / Project Leader 開「預算申請單」、簽核通過之後才會變成核准預算;
                在那之前核准預算維持上次核准的數字。
              </p>
            </div>
            {applyHref && (
              <a
                href={applyHref}
                data-budget-request-link
                className="shrink-0 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
              >
                前往預算申請單
              </a>
            )}
          </div>

          {labour.length > 0 && (
            <div data-approval-labour className="pl-6 text-xs">
              <b>I06 研發人力</b>(整個專案):估算 {formatMoney(labourEstimate)} 元,目前核准 {formatMoney(labourApproved)} 元,差{" "}
              {formatMoney(labourEstimate - labourApproved)} 元;{labour.length} 個階段有變動
            </div>
          )}

          {material.map((r) => (
            <div key={r.phaseId} data-approval-material={r.phaseId} className="pl-6 text-xs">
              <b>{APPROVAL_LABEL.MATERIAL}・{r.phaseName}</b>:估算 {formatMoney(r.estimate)} 元,目前核准 {formatMoney(r.approved)} 元,差{" "}
              {formatMoney(r.estimate - r.approved)} 元
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
