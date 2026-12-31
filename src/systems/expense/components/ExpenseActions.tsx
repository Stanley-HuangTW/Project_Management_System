"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { cancelExpenseRequest, decideExpenseRequest, decideExpenseSettlement, deleteExpenseRequest, submitExpenseRequest, withdrawExpenseSettlement, type ExpenseRequestDto } from "@/systems/expense/actions/expense";
import { actionErrorMessage } from "@/shared/lib/userError";

const primary = "rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40";
const approve = "rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-40";
const danger = "rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40";
const plain = "rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800";

/** 申請單上的動作:輪到我簽(核准 / 退回前一關 / 退回申請人)、申請人的送審 / 修改 / 撤回 / 刪除。 */
export function ExpenseActions({ request, compact = false, redirectAfterDelete = "/expense" }: { request: ExpenseRequestDto; compact?: boolean; redirectAfterDelete?: string }) {
  const router = useRouter();
  const { confirm, prompt, notify } = useDialogs();
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<{ error?: string }>, failTitle: string, after?: () => void) {
    setBusy(true);
    try {
      const result = await work();
      if (result.error) {
        await notify(result.error, { title: failTitle });
        return;
      }
      if (after) after();
      else router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "操作失敗,請稍後再試"), { title: failTitle });
    } finally {
      setBusy(false);
    }
  }

  async function sendBack(to: "PREVIOUS" | "APPLICANT") {
    const title = to === "PREVIOUS" ? "退回前一關" : "退回申請人";
    const hint = to === "PREVIOUS" ? "前一關的簽核人會收到通知,看過你的原因後重新簽。" : "申請人會收到通知,修改後重新送出,從第一關重簽。";
    const note = await prompt(`${title}:${request.numberLabel}「${request.title}」。${hint}請寫下原因。`, { title, placeholder: "原因", required: true, confirmLabel: "退回" });
    if (note === null) return;
    await run(() => decideExpenseRequest(request.id, "REJECTED", note, to), "無法退回");
  }

  async function approveIt() {
    const note = await prompt(`核准 ${request.numberLabel}「${request.title}」(${request.amount.toLocaleString("zh-TW")} 元)。要附備註的話寫在這裡,可以留空。`, { title: "核准", placeholder: "備註(選填)", confirmLabel: "核准" });
    if (note === null) return;
    await run(() => decideExpenseRequest(request.id, "APPROVED", note), "無法核准");
  }

  /** 送出;送過一次的(被退回後改過)順便問一句回覆簽核人的話。 */
  async function submitIt() {
    let reply = "";
    if (request.history.some((h) => h.action === "SUBMIT")) {
      const note = await prompt(`重新送出 ${request.numberLabel}「${request.title}」,從第一關重簽。要回覆簽核人這次改了什麼的話寫在這裡,可以留空(改過的項目與金額系統會自己列出來)。`, { title: "重新送出申請", placeholder: "回覆(選填)", confirmLabel: "送出" });
      if (note === null) return;
      reply = note;
    } else if (!(await confirm(`確定送出 ${request.numberLabel}「${request.title}」嗎?送出後會依序請每一關簽核。`, { title: "送出申請", confirmLabel: "送出" }))) return;
    await run(() => submitExpenseRequest(request.id, reply), "無法送出");
  }

  /** 老闆再次同意:核銷的實際金額超過核准的預估。 */
  async function signSettlement(decision: "APPROVED" | "REJECTED") {
    const actual = request.actualAmount ?? 0;
    const note = await prompt(
      decision === "APPROVED"
        ? `同意 ${request.numberLabel}「${request.title}」核銷:實際 ${actual.toLocaleString("zh-TW")} 元,超過核准的 ${request.amount.toLocaleString("zh-TW")} 元。同意後會記進專案預算的「實際支出」。要附備註的話寫在這裡,可以留空。`
        : `退回 ${request.numberLabel}「${request.title}」的核銷(實際 ${actual.toLocaleString("zh-TW")} 元,超過核准的 ${request.amount.toLocaleString("zh-TW")} 元),請寫下原因(申請人會收到通知,可以修改後重新核銷)。`,
      {
        title: decision === "APPROVED" ? "同意核銷" : "退回核銷",
        placeholder: decision === "APPROVED" ? "備註(選填)" : "原因",
        required: decision === "REJECTED",
        confirmLabel: decision === "APPROVED" ? "同意" : "退回",
      }
    );
    if (note === null) return;
    await run(() => decideExpenseSettlement(request.id, decision, note), decision === "APPROVED" ? "無法同意" : "無法退回");
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-expense-actions>
      {request.canSignSettlement && (
        <>
          <button type="button" disabled={busy} onClick={() => void signSettlement("APPROVED")} data-settle-approve className={approve}>
            同意核銷
          </button>
          <button type="button" disabled={busy} onClick={() => void signSettlement("REJECTED")} data-settle-reject className={danger}>
            退回核銷
          </button>
        </>
      )}
      {!compact && request.canWithdrawSettlement && (
        <button
          type="button"
          disabled={busy}
          data-settle-withdraw
          className={plain}
          onClick={async () => {
            const ok = await confirm(`確定撤回 ${request.numberLabel}「${request.title}」的核銷嗎?會回到「已核准」,可以修改後重新核銷。`, { title: "撤回核銷", confirmLabel: "撤回" });
            if (ok) await run(() => withdrawExpenseSettlement(request.id), "無法撤回");
          }}
        >
          撤回核銷
        </button>
      )}
      {request.canSign && (
        <>
          <button type="button" disabled={busy} onClick={() => void approveIt()} data-expense-approve className={approve}>
            核准
          </button>
          {request.canReturnPrevious && (
            <button type="button" disabled={busy} onClick={() => void sendBack("PREVIOUS")} data-expense-back className={danger}>
              退回前一關
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void sendBack("APPLICANT")} data-expense-reject className={danger}>
            退回申請人
          </button>
        </>
      )}
      {compact && (
        <Link href={`/expense/${request.id}`} className={plain}>
          查看
        </Link>
      )}
      {!compact && request.canEdit && (
        <>
          <Link href={`/expense/${request.id}?edit=1`} className={plain} data-expense-edit>
            修改
          </Link>
          <button
            type="button"
            disabled={busy}
            data-expense-submit
            className={primary}
            onClick={() => void submitIt()}
          >
            送出申請
          </button>
        </>
      )}
      {!compact && request.canCancel && (
        <button
          type="button"
          disabled={busy}
          data-expense-cancel
          className={plain}
          onClick={async () => {
            const ok = await confirm(request.status === "APPROVED"
                ? `確定撤回已核准的 ${request.numberLabel}「${request.title}」嗎?預算裡已承諾的 ${request.amount.toLocaleString("zh-TW")} 元會一併拿掉。`
                : `確定撤回 ${request.numberLabel}「${request.title}」嗎?撤回後簽核就停止,可以刪除或重新申請。`, { title: "撤回申請", confirmLabel: "撤回", danger: true });
            if (ok) await run(() => cancelExpenseRequest(request.id), "無法撤回");
          }}
        >
          撤回申請
        </button>
      )}
      {!compact && request.canDelete && (
        <button
          type="button"
          disabled={busy}
          data-expense-delete
          className={danger}
          onClick={async () => {
            const ok = await confirm(`確定刪除 ${request.numberLabel}「${request.title}」嗎?刪除後不能還原。`, { title: "刪除申請", confirmLabel: "刪除", danger: true });
            if (ok) await run(() => deleteExpenseRequest(request.id), "無法刪除", () => router.push(redirectAfterDelete));
          }}
        >
          刪除
        </button>
      )}
    </div>
  );
}
