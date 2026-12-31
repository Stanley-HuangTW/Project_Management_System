"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { getExpenseNreOptions, getExpensePhaseBudget, saveExpenseDraft, submitExpenseRequest, type ExpenseFormContext, type ExpenseNrePrefill, type ExpensePhaseBudget, type ExpenseRequestDto } from "@/systems/expense/actions/expense";
import { PhaseBudgetPanel } from "@/systems/expense/components/PhaseBudgetPanel";
import { checkPhaseBudget, phaseBudgetWarning, phaseForDate } from "@/systems/expense/lib/expensePhaseBudget";
import { additionHref } from "@/systems/expense/lib/expenseBudget";
import {
  EXPENSE_TYPES,
  SPEND_CATEGORY_LABELS,
  SUBJECT_HINTS,
  resolveRequestCategory,
  subjectKeys,
  type ExpenseDraftInput,
  type ExpenseRequestType,
} from "@/systems/expense/lib/expense";
import { actionErrorMessage } from "@/shared/lib/userError";
import { ExpenseLinesEditor, applyNreOption, draftTotal, fromDraftLines, keepSubItem, nreMatchesLines, nreOptionsFor, toDraftLines, type DraftLine } from "@/systems/expense/components/ExpenseLinesEditor";
import { taipeiTodayIso } from "@/shared/lib/timesheet";

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-neutral-400 dark:text-neutral-500">{hint}</span>}
    </label>
  );
}

/** 新增 / 修改費用申請。存草稿,或直接送出(依這一種申請的設定逐關簽核)。 */
export function ExpenseForm({ context, initial, prefill }: { context: ExpenseFormContext; initial?: ExpenseRequestDto; prefill?: ExpenseNrePrefill }) {
  const router = useRouter();
  const { notify, confirm } = useDialogs();
  const today = taipeiTodayIso();
  const [busy, setBusy] = useState(false);
  // 送過一次的單(被退回後修改):重新送出時可以回覆簽核人。
  const resubmit = !!initial?.history.some((h) => h.action === "SUBMIT");
  const [reply, setReply] = useState("");
  const [type, setType] = useState<ExpenseRequestType>(initial?.type ?? prefill?.type ?? "TRAVEL");
  const [boardId, setBoardId] = useState(initial?.boardId ?? prefill?.boardId ?? context.boards[0]?.id ?? "");
  const [groupId, setGroupId] = useState(initial?.groupId ?? prefill?.groupId ?? "");
  const [title, setTitle] = useState(initial?.title ?? prefill?.title ?? "");
  const [purpose, setPurpose] = useState(initial?.purpose ?? prefill?.purpose ?? "");
  // 預估明細:舊的申請沒有明細,就把原本的金額放成一列(科目請申請人補選)。
  const [lines, setLines] = useState<DraftLine[]>(
    initial
      ? initial.lines.length > 0
        ? toDraftLines(initial.lines)
        : [{ subject: "", amount: String(initial.amount), note: "" }]
      : prefill
        ? toDraftLines(prefill.lines)
        : [{ subject: "", amount: "", note: "" }]
  );
  const [costDate, setCostDate] = useState(initial?.costDate ?? prefill?.costDate ?? today);
  const [startDate, setStartDate] = useState(initial?.startDate ?? "");
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [destination, setDestination] = useState(initial?.destination ?? "");
  const [vendor, setVendor] = useState(initial?.vendor ?? prefill?.vendor ?? "");

  const board = context.boards.find((b) => b.id === boardId);
  // 預算階段(EVT1、EVT2…):費用算在哪個階段。沒手動選過,就依費用產生日期落在哪個階段的起訖日自動帶。
  const [phaseChoice, setPhaseChoice] = useState(initial?.phaseId ?? prefill?.phaseId ?? "");
  const [phaseTouched, setPhaseTouched] = useState(!!(initial?.phaseId ?? prefill?.phaseId));
  const phases = board?.phases ?? [];
  const phaseId = phaseTouched ? phaseChoice : (phaseForDate(phases, costDate) ?? "");
  const [phaseBudget, setPhaseBudget] = useState<{ key: string; data: ExpensePhaseBudget | null } | null>(null);
  useEffect(() => {
    if (!phaseId) return;
    let cancelled = false;
    const key = `${boardId}|${phaseId}`;
    getExpensePhaseBudget(boardId, phaseId)
      .then((r) => !cancelled && setPhaseBudget({ key, data: r.data ?? null }))
      .catch(() => !cancelled && setPhaseBudget({ key, data: null }));
    return () => {
      cancelled = true;
    };
  }, [boardId, phaseId]);
  // 這個專案的 NRE 報價項目:挑一項,費用就歸到那一項。看不到預算金額的人拿到的項目金額是 0、也沒有廠商與事由。
  const [nreLineId, setNreLineId] = useState<string | null>(initial?.nreLineId ?? prefill?.nreLineId ?? null);
  const [nre, setNre] = useState<{ boardId: string; options: ExpenseNrePrefill[] }>({ boardId: "", options: [] });
  useEffect(() => {
    let cancelled = false;
    getExpenseNreOptions(boardId)
      .then((options) => !cancelled && setNre({ boardId, options }))
      .catch(() => !cancelled && setNre({ boardId, options: [] }));
    return () => {
      cancelled = true;
    };
  }, [boardId]);
  const nreAll = nre.boardId === boardId ? nre.options : [];
  // 明細下面的清單:目前大項(申請類型)、目前階段的項目;跟明細的科目 / 子項相符的直接列,其他的按一下才展開。
  const nreInType = nreOptionsFor(nreAll, phases, groupId, phaseId).filter((o) => o.type === type);
  const nreMatched = nreInType.filter((o) => o.nreLineId === nreLineId || nreMatchesLines(o, lines));
  const [showOtherNre, setShowOtherNre] = useState(false);
  const nreShown = showOtherNre ? [...nreMatched, ...nreInType.filter((o) => !nreMatched.includes(o))] : nreMatched;
  const nreOthers = nreInType.length - nreMatched.length;
  const nreHasMoney = nreAll.some((o) => (o.lines[0]?.amount ?? 0) > 0);
  const picked = nreAll.find((o) => o.nreLineId === nreLineId) ?? null;
  /** 換了階段之後,原本挑的那一項不在清單裡就不再歸到它(已經帶入的內容留著)。 */
  const dropPickOutside = (nextGroupId: string, nextPhaseId: string) => {
    if (picked && !nreOptionsFor(nreAll, phases, nextGroupId, nextPhaseId).includes(picked)) setNreLineId(null);
  };

  function pickNre(id: string) {
    const option = nreAll.find((o) => o.nreLineId === id) ?? null;
    setNreLineId(option?.nreLineId ?? null);
    if (!option) return;
    // 金額 0 = 看不到金額,當成沒填。
    const fields = (o: ExpenseNrePrefill) => ({ title: o.title, vendor: o.vendor, purpose: o.purpose, lines: toDraftLines(o.lines).map((l) => (l.amount === "0" ? { ...l, amount: "" } : l)) });
    const next = applyNreOption({ title, vendor, purpose, lines }, fields(option), picked ? fields(picked) : null, subjectKeys(context.subjects[option.type]));
    setTitle(next.title);
    setVendor(next.vendor);
    setPurpose(next.purpose);
    setLines(next.lines);
    if (option.phaseId) {
      setPhaseChoice(option.phaseId);
      setPhaseTouched(true);
    }
  }

  const amountNum = draftTotal(lines);
  const subjects = context.subjects[type];
  // 簽核順序的預告:每一關的名稱;設了「超過多少元才簽」的標出這張要不要簽。
  const flow = context.flows[type]
    .map((s) => (s.amountOver === null ? s.label : `${s.label}(超過 ${s.amountOver.toLocaleString("zh-TW")} 元才簽${Number.isFinite(amountNum) && amountNum > s.amountOver ? ",這張要簽" : ""})`))
    .join(" → ");

  function input(): ExpenseDraftInput {
    return {
      type,
      boardId,
      groupId: groupId || null,
      itemId: initial?.itemId ?? prefill?.itemId ?? null,
      phaseId: phaseId || null,
      nreLineId,
      title,
      purpose,
      lines: fromDraftLines(lines),
      amount: amountNum,
      startDate: type === "TRAVEL" ? startDate || null : null,
      endDate: type === "TRAVEL" ? endDate || null : null,
      costDate,
      destination: type === "TRAVEL" ? destination || null : null,
      vendor: type === "TRAVEL" ? null : vendor || null,
    };
  }

  async function save(thenSubmit: boolean) {
    setBusy(true);
    try {
      const saved = await saveExpenseDraft(initial?.id ?? null, input());
      if (saved.error || !saved.id) {
        await notify(saved.error ?? "無法儲存", { title: "無法儲存" });
        return;
      }
      if (thenSubmit) {
        const ok = await confirm(`確定送出「${title.trim()}」(${amountNum.toLocaleString("zh-TW")} 元)嗎?簽核順序:${flow || "不需要簽核"}。`, { title: "送出申請", confirmLabel: "送出" });
        if (ok) {
          const sent = await submitExpenseRequest(saved.id, reply);
          if (sent.error) {
            await notify(`${sent.error}\n\n申請已存成草稿,處理好之後可以再送出。`, { title: "無法送出" });
          }
        }
      }
      router.push(`/expense/${saved.id}`);
      router.refresh();
    } catch (err) {
      await notify(actionErrorMessage(err, "儲存失敗,請稍後再試"), { title: "無法儲存" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      data-expense-form
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
      className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900"
    >
      {prefill && !initial && (
        <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200" data-expense-nre-source>
          已從「{prefill.sourceLabel}」帶入專案、階段、類型、金額與說明,可以再修改(金額由下面的明細加總)。
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="申請類型(大項)" required>
          <select
            value={type}
            onChange={(e) => {
              const next = e.target.value as ExpenseRequestType;
              setType(next);
              if (picked && picked.type !== next) setNreLineId(null);
              // 換類型:不在新類型清單裡的科目、子項清掉,請重新選。
              setShowOtherNre(false);
              setLines((prev) => prev.map((l) => keepSubItem(l.subject && !subjectKeys(context.subjects[next]).includes(l.subject) ? { ...l, subject: "" } : l, context.subItems[next])));
            }}
            disabled={!!initial && initial.status !== "DRAFT"} className={inputClass} data-field="type">
            {EXPENSE_TYPES.map((t) => (
              <option key={t} value={t}>
                {context.typeLabels[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="申請名稱" required>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} maxLength={200} data-field="title" placeholder="例如:EVT2 供應商拜訪" />
        </Field>
        <Field label="專案" required hint="費用算在這個專案的預算上;簽核的 PM、PL 也看這個專案的角色設定。">
          <select
            value={boardId}
            onChange={(e) => {
              setBoardId(e.target.value);
              setNreLineId(null);
              setShowOtherNre(false);
              setGroupId("");
              setPhaseChoice("");
              setPhaseTouched(false);
            }}
            className={inputClass}
            data-field="board"
          >
            {context.boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="階段" hint="選了階段,就由那個階段的 PMD、Project Leader 簽核;不選就看整個專案。">
          <select
            value={groupId}
            onChange={(e) => {
              setGroupId(e.target.value);
              dropPickOutside(e.target.value, phaseId);
            }}
            className={inputClass}
            data-field="group"
          >
            <option value="">(整個專案)</option>
            {board?.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="預算階段" hint="費用算在專案的哪個預算階段,階段的預算管控才算得到這筆;預設依費用產生日期落在哪個階段。">
          <select
            value={phaseId}
            onChange={(e) => {
              setPhaseChoice(e.target.value);
              setPhaseTouched(true);
              dropPickOutside(groupId, e.target.value);
            }}
            className={inputClass}
            data-field="phase"
          >
            <option value="">(不指定階段)</option>
            {phases.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}({p.startDate} ~ {p.endDate})
              </option>
            ))}
          </select>
        </Field>
        <Field label="費用產生日期" required hint="費用預計發生的日子,核銷與預算依這一天入帳。">
          <input type="date" value={costDate} onChange={(e) => setCostDate(e.target.value)} className={inputClass} data-field="costDate" />
        </Field>
        {type === "TRAVEL" ? (
          <>
            <Field label="出差開始日期" required>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} data-field="startDate" />
            </Field>
            <Field label="出差結束日期" required>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} data-field="endDate" />
            </Field>
            <Field label="出差地點">
              <input value={destination} onChange={(e) => setDestination(e.target.value)} className={inputClass} data-field="destination" />
            </Field>
          </>
        ) : (
          <Field label={type === "THIRD_PARTY" ? "委外廠商 / 設計公司 / 認證機構" : "廠商"}>
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} className={inputClass} data-field="vendor" />
          </Field>
        )}
      </div>
      <div>
        <span className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
          預估費用明細(台幣,元)<span className="ml-0.5 text-red-500">*</span>
        </span>
        <p className="mb-2 text-[11px] text-neutral-400 dark:text-neutral-500">一個會計科目一列,可以列多筆;選了科目後在右邊的欄位寫這筆費用的細部資訊(品名、用途、數量…);申請金額是各列加總。這是預估,核准後費用還沒發生,之後向 ERP 請款時再依實際花費核銷。</p>
        {SUBJECT_HINTS[type] && (
          <p className="mb-2 rounded-md bg-neutral-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" data-subject-hint>
            {SUBJECT_HINTS[type]}
          </p>
        )}
        <ExpenseLinesEditor lines={lines} onChange={setLines} subjects={subjects} subItems={context.subItems[type]} total={amountNum} totalLabel="預估合計(申請金額)" />
      </div>
      {nreAll.length > 0 && (
        <fieldset data-field="nreLine" className="min-w-0">
          <legend className="mb-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">歸屬的 NRE 項目</legend>
          <p className="mb-2 text-[11px] text-neutral-400 dark:text-neutral-500">
            這個專案 NRE 報價單上屬於這個大項的項目,依上面明細選的會計科目、子項與階段列出。挑一項,費用就歸到它,空著的欄位會一併帶入{nreHasMoney ? "" : "(金額請自己填)"};只能掛到大項的費用,維持「不指定項目」。
          </p>
          <ul className="max-h-60 divide-y divide-neutral-100 overflow-y-auto rounded-md border border-neutral-300 dark:divide-neutral-800 dark:border-neutral-600">
            {[null, ...nreShown].map((o) => (
              <li key={o?.nreLineId ?? "none"}>
                <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800" data-nre-option={o?.nreLineId ?? ""}>
                  <input type="radio" name="nreLine" checked={(o?.nreLineId ?? null) === nreLineId} onChange={() => pickNre(o?.nreLineId ?? "")} />
                  <span className="min-w-0 flex-1 text-neutral-800 dark:text-neutral-100">
                    {o ? `${o.title}${o.subItem ? `(${o.subItem})` : ""}${o.lines[0]?.amount ? ` · ${o.lines[0].amount.toLocaleString("zh-TW")} 元` : ""}` : "不指定項目,只掛到大項"}
                  </span>
                  {o && <span className="shrink-0 text-[11px] text-neutral-400 dark:text-neutral-500">{o.phaseName ?? "整個專案"}</span>}
                </label>
              </li>
            ))}
            {nreLineId && nre.boardId === boardId && !picked && (
              <li className="px-2.5 py-1.5 text-xs text-neutral-500 dark:text-neutral-400">原本歸的 NRE 項目已經不在報價單上;選上面任一項可以改掛。</li>
            )}
          </ul>
          {nreInType.length === 0 ? (
            <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">這個大項(目前的階段)在 NRE 報價單上沒有項目,費用直接掛在大項。</p>
          ) : (
            nreOthers > 0 && (
              <button type="button" onClick={() => setShowOtherNre((v) => !v)} data-nre-more className="mt-1 text-xs text-blue-600 hover:underline dark:text-blue-400">
                {showOtherNre ? "只看跟明細相符的" : `${nreMatched.length === 0 ? "沒有跟明細相符的項目;" : ""}顯示這個大項的其他 ${nreOthers} 項`}
              </button>
            )
          )}
        </fieldset>
      )}
      {(() => {
        // 預算對照:選了階段、而且看得到預算金額的人才顯示;類別由科目決定(委外認證記驗證與認證…)。
        if (!phaseId || !phaseBudget || phaseBudget.key !== `${boardId}|${phaseId}` || !phaseBudget.data) return null;
        const resolved = resolveRequestCategory(type, lines.map((l) => l.subject).filter(Boolean), subjects);
        if ("error" in resolved) return <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{resolved.error}</p>;
        const label = SPEND_CATEGORY_LABELS[resolved.category];
        const check = checkPhaseBudget(phaseBudget.data.rows[resolved.category], amountNum);
        const addHref = phaseBudget.data.canAdd ? additionHref(boardId, { phaseId, category: resolved.category, amount: -check.remaining }) : null;
        return <PhaseBudgetPanel phaseName={phaseBudget.data.phaseName} categoryLabel={label} check={check} warning={phaseBudgetWarning(check, phaseBudget.data.phaseName, label)} linked={phaseBudget.data.linked} addHref={addHref} newTab />;
      })()}
      <Field label="事由 / 說明">
        <textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={4} className={inputClass} data-field="purpose" />
      </Field>

      <p className="rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300" data-expense-flow>
        簽核順序(依序):{flow || "不需要簽核"}。核准後請依實際花費核銷。
      </p>

      {resubmit && (
        <Field label="回覆簽核人:這次改了什麼" hint="選填;按「儲存並送出」時一起送出。改過的項目與金額系統會自己列出來。">
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} maxLength={4000} className={inputClass} data-field="reply" />
        </Field>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} data-expense-save className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
          存成草稿
        </button>
        <button type="button" disabled={busy} data-expense-save-submit onClick={() => void save(true)} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40">
          儲存並送出
        </button>
      </div>
    </form>
  );
}
