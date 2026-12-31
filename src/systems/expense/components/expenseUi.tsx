import Link from "next/link";
import { Check, Circle, Clock, Pencil, X } from "lucide-react";
import { EXPENSE_STATUS_LABELS, signerWithVia, type ExpenseRequestStatus } from "@/systems/expense/lib/expense";
import type { ExpenseRequestDto } from "@/systems/expense/actions/expense";
import { returnedToMe, type SignEventDto } from "@/systems/expense/lib/expenseSignLog";
import { sumLines, type ExpenseLine } from "@/systems/expense/lib/expense";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";

export const money = (n: number) => `${n.toLocaleString("zh-TW")} 元`;

const STATUS_CLASS: Record<ExpenseRequestStatus, string> = {
  DRAFT: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
  PENDING: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  APPROVED: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  REJECTED: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  CANCELED: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400",
  SETTLING: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  SETTLED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
};

export function StatusBadge({ status }: { status: ExpenseRequestStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>{EXPENSE_STATUS_LABELS[status]}</span>;
}

/**
 * 簽核進度:每一關一個小標籤,用顏色加圖示標出狀態 —— 已簽(綠、勾)、退回(紅、叉)、現在簽核中(琥珀、時鐘)、還沒輪到(灰、空圈)。
 * 游標移上去看簽核人與時間。列表與預算申請單共用。
 */
export function StepProgress({ steps, status }: { steps: ExpenseRequestDto["steps"]; status: ExpenseRequestStatus }) {
  if (steps.length === 0) return <span className="text-xs text-neutral-400">{status === "APPROVED" ? "不需要簽核" : "—"}</span>;
  const currentOrder = status === "PENDING" ? steps.find((s) => s.decision === null)?.order : undefined;
  return (
    <ol className="flex flex-wrap items-center gap-1" data-step-progress>
      {steps.map((s) => {
        const state = s.decision === "APPROVED" ? "approved" : s.decision === "REJECTED" ? "rejected" : s.order === currentOrder ? "current" : "waiting";
        const name = s.label?.trim() || s.kindLabel;
        const tone =
          state === "approved"
            ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
            : state === "rejected"
              ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200"
              : state === "current"
                ? "bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:ring-amber-700"
                : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400";
        const word = state === "approved" ? "已簽" : state === "rejected" ? "退回" : state === "current" ? "簽核中" : "待簽";
        const who = s.decision ? `${signerWithVia(s.decidedByName, s.viaName)}${s.decidedAt ? ` ${taipeiDateTime(s.decidedAt).slice(0, 16)}` : ""}` : `等 ${s.approverNames.join("、")}`;
        return (
          <li key={s.order} data-step-state={state} title={`第 ${s.order} 關 ${name}:${word}(${who})`} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>
            {state === "approved" ? <Check size={11} /> : state === "rejected" ? <X size={11} /> : state === "current" ? <Clock size={11} /> : <Circle size={10} />}
            {name}
          </li>
        );
      })}
    </ol>
  );
}

/** 申請單列表(我的申請、全部申請、待我簽核共用)。 */
export function ExpenseTable({ rows, showApplicant = false, empty }: { rows: ExpenseRequestDto[]; showApplicant?: boolean; empty: string }) {
  if (rows.length === 0) {
    return <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
      <table className="w-full min-w-[940px] text-sm" data-expense-table>
        <thead className="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
          <tr>
            <th className="px-3 py-2 text-left font-medium">單號</th>
            <th className="px-3 py-2 text-left font-medium">類型</th>
            <th className="px-3 py-2 text-left font-medium">名稱</th>
            <th className="px-3 py-2 text-left font-medium">專案 / 階段</th>
            {showApplicant && <th className="px-3 py-2 text-left font-medium">申請人</th>}
            <th className="px-3 py-2 text-right font-medium" title="申請的預估金額:核准後只是同意這筆費用會產生,錢還沒花">預估金額</th>
            <th className="px-3 py-2 text-right font-medium" title="已向公司 ERP 請款、核銷後的實際金額:費用已經產生">已發生金額</th>
            <th className="px-3 py-2 text-left font-medium">狀態</th>
            <th className="px-3 py-2 text-left font-medium">簽核進度</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
          {rows.map((r) => (
            <tr key={r.id} data-expense-row={r.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-800">
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">
                <Link href={`/expense/${r.id}`} className="hover:text-blue-600">
                  {r.numberLabel}
                </Link>
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">{r.typeLabel}</td>
              <td className="max-w-[260px] truncate px-3 py-2 text-neutral-900 dark:text-neutral-100">
                <Link href={`/expense/${r.id}`} className="hover:text-blue-600" title={r.title}>
                  {r.title}
                </Link>
              </td>
              <td className="max-w-[220px] truncate px-3 py-2 text-neutral-600 dark:text-neutral-300">
                {r.boardName}
                {r.groupName && <span className="text-neutral-400 dark:text-neutral-500"> / {r.groupName}</span>}
              </td>
              {showApplicant && <td className="whitespace-nowrap px-3 py-2 text-neutral-600 dark:text-neutral-300">{r.applicantName ?? "—"}</td>}
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-900 dark:text-neutral-100">{money(r.amount)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-neutral-600 dark:text-neutral-300">{r.status !== "SETTLED" || r.actualAmount === null ? "—" : money(r.actualAmount)}</td>
              <td className="px-3 py-2">
                {r.canEdit ? (
                  // 草稿 / 被退回的申請(自己的):點狀態直接進到修改畫面。
                  <Link href={`/expense/${r.id}?edit=1`} title="點一下修改這張申請" data-expense-status-edit className="inline-flex items-center gap-1 rounded hover:ring-2 hover:ring-blue-400">
                    <StatusBadge status={r.status} />
                    <Pencil size={11} className="text-blue-600 dark:text-blue-400" aria-hidden />
                  </Link>
                ) : (
                  <StatusBadge status={r.status} />
                )}
              </td>
              <td className="px-3 py-2">
                <StepProgress steps={r.steps ?? []} status={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 簽核歷程:送出、核准、退回、重新送出每一步,時間、誰、備註、改了什麼。 */
export function SignHistory({ history }: { history: SignEventDto[] }) {
  if (history.length === 0) return null;
  return (
    <div data-sign-history>
      <h3 className="mb-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400">簽核歷程</h3>
      <ol className="space-y-1.5 border-l border-neutral-200 pl-3 dark:border-neutral-700">
        {history.map((h) => (
          <li key={h.id} className="text-sm" data-history-action={h.action}>
            <div className="text-neutral-800 dark:text-neutral-100">
              <span className="mr-2 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">{taipeiDateTime(h.at).slice(0, 16)}</span>
              {h.title}
              <span className="ml-2 text-xs text-neutral-500 dark:text-neutral-400">{signerWithVia(h.actorName, h.viaName)}</span>
            </div>
            {h.note && <p className="whitespace-pre-wrap text-xs text-neutral-600 dark:text-neutral-300">備註:{h.note}</p>}
            {h.changes &&
              (h.changes.length === 0 ? (
                <p className="text-xs text-neutral-400">內容沒有修改。</p>
              ) : (
                <ul className="text-xs text-amber-700 dark:text-amber-300" data-history-changes>
                  {h.changes.map((c, i) => (
                    <li key={i}>・{c}</li>
                  ))}
                </ul>
              ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 簽核紀錄:依序每一關,誰簽了、什麼時候、說了什麼;還沒簽的標出輪到誰。剛被退回前一關的,先講誰退的、為什麼。 */
export function ExpenseSteps({ request }: { request: Pick<ExpenseRequestDto, "steps" | "status"> & { history?: SignEventDto[] } }) {
  const returned = request.status === "PENDING" ? returnedToMe(request.history ?? []) : null;
  const notice = returned && (
    <p className="mb-2 whitespace-pre-wrap rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-returned-notice>
      {returned.stepLabel}({returned.by})退回前一關,請重看後再簽:{returned.note}
    </p>
  );
  if (request.steps.length === 0 && !notice) {
    return <p className="text-sm text-neutral-400">{request.status === "APPROVED" ? "這張申請不需要簽核(每一關都略過了)。" : "還沒送審。"}</p>;
  }
  const currentOrder = request.status === "PENDING" ? request.steps.find((s) => s.decision === null)?.order : undefined;
  return (
    <>
      {notice}
      <ol className="space-y-2" data-expense-steps>
        {request.steps.map((s) => (
          <li key={s.order} className="flex items-start gap-2 text-sm" data-step-state={s.decision ?? (s.order === currentOrder ? "current" : "waiting")}>
            <span className="mt-0.5 shrink-0">
              {s.decision === "APPROVED" ? (
                <Check size={15} className="text-green-600" />
              ) : s.decision === "REJECTED" ? (
                <X size={15} className="text-red-600" />
              ) : s.order === currentOrder ? (
                <Clock size={15} className="text-amber-500" />
              ) : (
                <Circle size={13} className="mt-0.5 text-neutral-300 dark:text-neutral-600" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-neutral-800 dark:text-neutral-100">
                第 {s.order} 關 · {s.kindLabel}
                <span className="ml-2 text-xs text-neutral-500 dark:text-neutral-400">
                  {s.decision ? `${signerWithVia(s.decidedByName, s.viaName)} ${s.decision === "APPROVED" ? "核准" : "退回"}${s.decidedAt ? `(${taipeiDateTime(s.decidedAt).slice(0, 16)})` : ""}` : `等 ${s.approverNames.join("、")}`}
                </span>
              </div>
              {s.comment && <div className="text-xs text-neutral-500 dark:text-neutral-400">備註:{s.comment}</div>}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

/** 申請內容(唯讀)。 */
/** 「歸到哪個 NRE 項目」那一行的文字。 */
export function nreItemText(r: Pick<ExpenseRequestDto, "nreLineId" | "nreItem">): string {
  if (!r.nreLineId) return "未指定(只掛到大項)";
  if (!r.nreItem) return "原本歸的項目已經不在 NRE 報價單上";
  const { title, subItem, phaseName, amount } = r.nreItem;
  return `${title}${subItem ? `(${subItem})` : ""} · ${phaseName ?? "整個專案"}${amount !== null ? ` · 報價 ${money(amount)}` : ""}`;
}

export function ExpenseFacts({ request: r }: { request: ExpenseRequestDto }) {
  const row = (label: string, value: string | null) =>
    value ? (
      <div className="flex gap-3 py-1.5 text-sm">
        <dt className="w-24 shrink-0 text-neutral-500 dark:text-neutral-400">{label}</dt>
        <dd className="min-w-0 whitespace-pre-wrap break-words text-neutral-900 dark:text-neutral-100">{value}</dd>
      </div>
    ) : null;
  return (
    <dl className="divide-y divide-neutral-100 dark:divide-neutral-700" data-expense-facts>
      {row("申請人", r.applicantName ?? "—")}
      {row("類型", r.typeLabel)}
      {row("專案", r.boardName)}
      {row("階段", r.groupName)}
      {row("預算階段", r.phaseName)}
      {row("工作項", r.itemName)}
      {row("NRE 項目", nreItemText(r))}
      {r.type === "TRAVEL" && row("出差期間", r.startDate && r.endDate ? `${r.startDate} ~ ${r.endDate}` : null)}
      {r.type === "TRAVEL" && row("出差地點", r.destination)}
      {row("廠商", r.vendor)}
      {row("費用產生日", r.costDate)}
      {row("事由", r.purpose)}
    </dl>
  );
}

/** 一張明細表:科目、金額、備註,最後一列合計。沒有明細(舊的申請)就只顯示總額。 */
function LinesTable({ lines, total, totalLabel }: { lines: ExpenseLine[]; total: number; totalLabel: string }) {
  return (
    <table className="w-full text-sm" data-expense-lines-table>
      {lines.length > 0 && (
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-700">
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="py-1.5 pr-3 text-neutral-700 dark:text-neutral-200">{l.subject}</td>
              <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums text-neutral-900 dark:text-neutral-100">{money(l.amount)}</td>
              <td className="py-1.5 text-xs text-neutral-500 dark:text-neutral-400">{l.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      )}
      <tfoot>
        <tr className="border-t border-neutral-200 font-medium dark:border-neutral-600">
          <td className="py-1.5 pr-3 text-neutral-700 dark:text-neutral-200">{totalLabel}</td>
          <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums text-neutral-900 dark:text-neutral-100">{money(total)}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

/**
 * 費用的兩個階段:
 *   預估 — 申請時的明細;核准 = 總經理同意這筆費用會產生,但錢還沒花(預算裡記成已承諾)。
 *   已發生 — 向公司 ERP 請款(讀報支單 Excel 或手動核銷)之後的實際明細;費用已經產生(預算裡記成實際支出)。
 */
export function ExpenseStages({ request: r }: { request: ExpenseRequestDto }) {
  const settled = r.status === "SETTLED" && r.actualAmount !== null;
  const approved = r.status === "APPROVED" || r.status === "SETTLING" || r.status === "SETTLED";
  const estimateNote = settled
    ? "這是核准時的預估。"
    : approved
      ? "總經理已同意這筆費用,但費用尚未實際發生(先記成專案預算的「已承諾」)。"
      : r.status === "PENDING"
        ? "簽核中:還沒核准。"
        : "還沒核准。";
  const diff = settled ? (r.actualAmount ?? 0) - r.amount : 0;
  // 核銷超過預估、等老闆再次同意:實際明細已經填了,但還沒記進預算。
  const waiting = r.status === "SETTLING" && r.actualAmount !== null;
  const rejected = r.status === "APPROVED" && !!r.settleComment;
  return (
    <div className="grid gap-4 md:grid-cols-2" data-expense-stages>
      <section className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-stage="estimate">
        <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">① 預估(申請金額)</h2>
        <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">{estimateNote}</p>
        <LinesTable lines={r.lines} total={r.lines.length > 0 ? sumLines(r.lines) : r.amount} totalLabel="預估合計" />
      </section>
      <section
        className={`rounded-lg border p-4 ${settled ? "border-emerald-200 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20" : "border-dashed border-neutral-300 bg-white dark:border-neutral-600 dark:bg-neutral-900"}`}
        data-stage="actual"
      >
        <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">② 已發生(已向 ERP 請款)</h2>
        {settled ? (
          <>
            <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
              費用已經發生,實際發生日 {r.actualDate}
              {r.settledAt ? `,核銷時間 ${taipeiDateTime(r.settledAt).slice(0, 16)}` : ""}。
            </p>
            <LinesTable lines={r.actualLines} total={r.actualAmount ?? 0} totalLabel="實際合計" />
            {diff !== 0 && <p className={`mt-2 text-xs ${diff > 0 ? "text-red-600" : "text-green-700"}`}>比預估的{diff > 0 ? "多" : "少"} {Math.abs(diff).toLocaleString("zh-TW")} 元</p>}
            {r.settlementNote && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-neutral-500 dark:text-neutral-400">說明:{r.settlementNote}</p>}
            {r.settleDecidedByName && diff > 0 && (
              <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400" data-settle-reapproved>
                超過預估的部分已由 {signerWithVia(r.settleDecidedByName, r.settleViaName)} 再次同意{r.settleDecidedAt ? `(${taipeiDateTime(r.settleDecidedAt).slice(0, 16)})` : ""}{r.settleComment ? `:${r.settleComment}` : ""}
              </p>
            )}
          </>
        ) : waiting ? (
          <>
            <p className="mb-2 text-xs text-amber-700 dark:text-amber-400" data-settle-waiting>
              核銷中:實際 {money(r.actualAmount ?? 0)} 超過核准的預估 {money(r.amount)},等 {r.settleApproverNames.join("、")} 再次同意後才記成已發生。
            </p>
            <LinesTable lines={r.actualLines} total={r.actualAmount ?? 0} totalLabel="實際合計(待同意)" />
            {r.settlementNote && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-neutral-500 dark:text-neutral-400">說明:{r.settlementNote}</p>}
          </>
        ) : (
          <>
            {rejected && (
              <p className="mb-1 text-xs text-red-600 dark:text-red-400" data-settle-rejected>
                上次核銷超過預估,被{r.settleDecidedByName ? signerWithVia(r.settleDecidedByName, r.settleViaName) : "老闆"}退回:{r.settleComment}
              </p>
            )}
            <p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">尚未發生。向公司 ERP 請款(讀 ERP 報支單 Excel 或手動建立核銷)之後,這裡會顯示實際發生的明細。</p>
          </>
        )}
      </section>
    </div>
  );
}
