import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { money } from "@/systems/expense/components/expenseUi";
import { percentOf, type CategoryUsage, type SubUsage, type Usage } from "@/systems/expense/lib/expenseApprovalBudget";
import type { ExpenseApprovalBudgetDto } from "@/systems/expense/actions/expense";

/** 三段用量的顏色(順序固定,色弱也分得開);剩餘是灰底。淺色底的兩個對比較低,所以數字一律用文字標出來。 */
const PARTS = [
  { key: "spent", label: "已發生", bg: "bg-[#257de0] dark:bg-[#338ced]", stroke: "stroke-[#257de0] dark:stroke-[#338ced]" },
  { key: "committed", label: "已核准・尚未發生", bg: "bg-[#00b894] dark:bg-[#00a888]", stroke: "stroke-[#00b894] dark:stroke-[#00a888]" },
  { key: "thisAmount", label: "這次花費", bg: "bg-[#f47230] dark:bg-[#e76624]", stroke: "stroke-[#f47230] dark:stroke-[#e76624]" },
] as const;

type Segment = { label: string; value: number; stroke: string; bg: string };

const REST = { label: "剩餘", stroke: "stroke-neutral-200 dark:stroke-neutral-700", bg: "bg-neutral-200 dark:bg-neutral-700" };

/** 圓餅(環狀):各段占整圈的比例,中間寫「這次」占分母的百分比。超出預算時整圈是用量,百分比照樣對預算算(可以超過 100%)。 */
function Donut({ title, segments, percent, over, note }: { title: string; segments: Segment[]; percent: number | null; over: boolean; note: string }) {
  const total = segments.reduce((t, s) => t + s.value, 0);
  const shown = segments.filter((s) => s.value > 0);
  const gap = shown.length > 1 ? 0.8 : 0;
  return (
    <figure className="flex min-w-[15rem] flex-1 flex-wrap items-center gap-3" data-budget-donut>
      <svg viewBox="0 0 42 42" className="h-28 w-28 shrink-0" role="img" aria-label={`${title}:這次占 ${percent ?? "—"}%`}>
        {shown.map((s, i) => {
          const before = shown.slice(0, i).reduce((t, x) => t + x.value, 0);
          const length = Math.max((s.value / total) * 100 - gap, 0.5);
          return (
            <circle key={s.label} cx="21" cy="21" r="15.9155" fill="none" strokeWidth="7" className={s.stroke} strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={25 - (before / total) * 100}>
              <title>{`${s.label} ${money(s.value)}(${percentOf(s.value, total) ?? 0}%)`}</title>
            </circle>
          );
        })}
        <text x="21" y="22.5" textAnchor="middle" className={`text-[7px] font-semibold ${over ? "fill-red-600 dark:fill-red-400" : "fill-neutral-900 dark:fill-neutral-100"}`}>
          {percent === null ? "—" : `${percent}%`}
        </text>
      </svg>
      <figcaption className="min-w-0 flex-1 text-xs text-neutral-600 dark:text-neutral-300">
        <p className="font-medium text-neutral-800 dark:text-neutral-100">{title}</p>
        <p className="mb-1 text-[11px] text-neutral-400 dark:text-neutral-500">{note}</p>
        <ul className="space-y-0.5">
          {segments.map((s) => (
            <li key={s.label} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-sm ${s.bg}`} />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span className="tabular-nums text-neutral-900 dark:text-neutral-100">{money(s.value)}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

const usageSegments = (u: Usage): Segment[] => [...PARTS.map((p) => ({ label: p.label, value: u[p.key], stroke: p.stroke, bg: p.bg })), { ...REST, value: Math.max(u.remaining, 0) }];

const subSegments = (s: SubUsage): Segment[] => [
  { label: "之前已核准", value: s.earlier, stroke: PARTS[0].stroke, bg: PARTS[0].bg },
  { label: "這次花費", value: s.thisAmount, stroke: PARTS[2].stroke, bg: PARTS[2].bg },
  { ...REST, value: Math.max(s.remaining, 0) },
];

/** 一個大項一條:三段用量畫在同一個尺度上,直線是核准預算的位置,超出的部分會凸過直線。 */
function CategoryBar({ row, label, scale, current }: { row: CategoryUsage; label: string; scale: number; current: boolean }) {
  return (
    <li data-budget-bar={row.type} data-over={row.over ? "true" : "false"}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className={current ? "font-semibold text-neutral-900 dark:text-neutral-100" : "text-neutral-700 dark:text-neutral-200"}>
          {label}
          {current && " ←這次"}
        </span>
        <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
          核准 {row.budget > 0 ? money(row.budget) : "—"} ·{" "}
          <span className={row.over ? "font-medium text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}>
            {row.over ? `超出 ${money(-row.remaining)}` : `剩餘 ${money(row.remaining)}`}
          </span>
        </span>
      </div>
      <div className="relative mt-1 h-3.5 rounded-sm bg-neutral-100 dark:bg-neutral-800">
        <div className="flex h-full gap-[2px] overflow-hidden rounded-sm">
          {PARTS.map((p) =>
            row[p.key] > 0 ? <div key={p.key} className={p.bg} style={{ width: `${(row[p.key] / scale) * 100}%` }} title={`${label} · ${p.label} ${money(row[p.key])}`} /> : null
          )}
        </div>
        {row.budget > 0 && <div className="absolute -top-0.5 h-[1.125rem] w-0.5 bg-neutral-900 dark:bg-neutral-100" style={{ left: `calc(${(row.budget / scale) * 100}% - 1px)` }} title={`${label} 核准預算 ${money(row.budget)}`} />}
      </div>
    </li>
  );
}

export function ApprovalBudgetPanel({ data }: { data: ExpenseApprovalBudgetDto }) {
  const { categories, total, current, subs, typeLabels } = data;
  if (!current) return null;
  const label = typeLabels[current.type];
  const scale = Math.max(1, ...categories.map((c) => Math.max(c.budget, c.spent + c.committed + c.thisAmount)));
  const overSubs = subs.filter((s) => s.over);
  const tile = (name: string, value: string, tone = "text-neutral-900 dark:text-neutral-100") => (
    <div className="min-w-[8rem] flex-1">
      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{name}</div>
      <div className={`text-base font-semibold ${tone}`}>{value}</div>
    </div>
  );
  return (
    <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900" data-approval-budget data-over={current.over ? "true" : "false"}>
      <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">專案預算與這次花費</h2>

      {current.over ? (
        <p className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300" data-budget-alert="over">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            {current.budget > 0 ? `超出預算:加上這次,「${label}」超過核准預算 ${money(-current.remaining)}。` : `「${label}」沒有核准預算,這筆費用沒有預算可以對照。`}
          </span>
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300" data-budget-alert="ok">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
          <span>在預算內:簽過之後「{label}」還剩 {money(current.remaining)}。</span>
        </p>
      )}
      {overSubs.map((s) => (
        <p key={s.name} className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300" data-budget-alert="sub">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>「{s.name}」超過 NRE 估算 {money(-s.remaining)}。</span>
        </p>
      ))}

      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {tile("這次花費", money(current.thisAmount))}
        {tile(`${label.split(" ")[0]} 核准預算`, current.budget > 0 ? money(current.budget) : "—")}
        {tile(`${label.split(" ")[0]} 簽後剩餘`, money(current.remaining), current.over ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400")}
        {tile("整個專案簽後剩餘", money(total.remaining), total.over ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400")}
      </div>

      <div className="flex flex-wrap gap-4">
        {current.budget > 0 && <Donut title={`占大項「${label}」預算`} note="全專案(所有階段)的核准預算" segments={usageSegments(current)} percent={percentOf(current.thisAmount, current.budget)} over={current.over} />}
        {subs.map((s) =>
          s.estimate > 0 ? (
            <Donut key={s.name} title={`占子項「${s.name}」`} note={`NRE 估算 ${money(s.estimate)}`} segments={subSegments(s)} percent={percentOf(s.thisAmount, s.estimate)} over={s.over} />
          ) : (
            <p key={s.name} className="min-w-[15rem] flex-1 self-center text-xs text-neutral-500 dark:text-neutral-400">
              子項「{s.name}」:這次 {money(s.thisAmount)};NRE 報價單上沒有這個子項的估算,算不出比例。
            </p>
          )
        )}
      </div>
      {subs.length === 0 && <p className="text-xs text-neutral-500 dark:text-neutral-400">這張申請沒有指定子項或 NRE 項目,只能對照大項。</p>}

      <div>
        <p className="mb-1 text-xs font-medium text-neutral-700 dark:text-neutral-200">專案各大項預算與用量</p>
        <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          {PARTS.map((p) => (
            <span key={p.key} className="flex items-center gap-1">
              <span className={`h-2 w-2 rounded-sm ${p.bg}`} />
              {p.label}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="h-3 w-0.5 bg-neutral-900 dark:bg-neutral-100" />
            核准預算
          </span>
        </p>
        <ul className="space-y-2">
          {categories.map((c) => (
            <CategoryBar key={c.type} row={c} label={typeLabels[c.type]} scale={scale} current={c.type === current.type} />
          ))}
        </ul>
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer text-neutral-500 dark:text-neutral-400">看數字表</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[32rem] tabular-nums" data-budget-table>
            <thead className="text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="py-1 text-left font-normal">大項</th>
                {["核准預算", "已發生", "尚未發生", "這次", "剩餘"].map((h) => (
                  <th key={h} className="py-1 pl-3 text-right font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 text-neutral-900 dark:divide-neutral-800 dark:text-neutral-100">
              {[...categories.map((c) => ({ name: typeLabels[c.type], u: c as Usage })), { name: "整個專案", u: total }].map(({ name, u }) => (
                <tr key={name}>
                  <td className="py-1">{name}</td>
                  {[u.budget, u.spent, u.committed, u.thisAmount, u.remaining].map((v, i) => (
                    <td key={i} className={`py-1 pl-3 text-right ${i === 4 && u.over ? "text-red-600 dark:text-red-400" : ""}`}>
                      {v.toLocaleString("zh-TW")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
