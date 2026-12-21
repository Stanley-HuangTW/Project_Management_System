"use client";

import { useEffect, useState } from "react";
import { HScrollPane } from "@/components/ui/HScrollPane";
import { formatMoney } from "@/lib/cost";
import { getNreProject, type NreProject } from "@/lib/actions/nre";
import { NRE_CATEGORIES, NRE_CATEGORY_GUIDE, NRE_CATEGORY_ROWS, NRE_DISPLAY_LABELS, WHOLE_PROJECT_LABEL, canCoverWholeProject, formatDateRange } from "@/lib/nre";
import { nextNreDetailSort, viewNreDetail, type NreDetailKey, type NreDetailSort } from "@/lib/nreDetailView";

/**
 * 整個專案的 NRE:每個階段的報價單、每一類的小計,涵蓋整個專案的委託開發另成一列,最後是全部加總;
 * 再來是「各類別」(每一類一列:筆數、金額、占比),最下面是每一類每一筆的明細
 * (範圍、細項、廠商、估算基礎、數量、單價、金額、有沒有進核准預算)。唯讀——要編輯、匯入、匯出請在上面選單一階段。
 */
/** 階段 × 類別那張表可以調整順序、排序的欄位(階段在最前面,固定不動)。 */
type MatrixCol = (typeof NRE_CATEGORIES)[number] | "total" | "share";
const MATRIX_COLS: MatrixCol[] = [...NRE_CATEGORIES, "total", "share"];
type MatrixSortKey = MatrixCol | "phase";
type MatrixPrefs = { order: MatrixCol[]; sort: { key: MatrixSortKey; dir: "asc" | "desc" } | null };
const MATRIX_PREFS_KEY = "nreProjectColumns";

/** 記在這台瀏覽器的欄位順序與排序(每個人自己的);壞掉或舊版的資料就回到預設。 */
function loadMatrixPrefs(): MatrixPrefs {
  const fallback: MatrixPrefs = { order: MATRIX_COLS, sort: null };
  try {
    const raw = JSON.parse(localStorage.getItem(MATRIX_PREFS_KEY) ?? "null") as { order?: unknown; sort?: { key?: unknown; dir?: unknown } | null } | null;
    if (!raw) return fallback;
    const saved = Array.isArray(raw.order) ? (raw.order as unknown[]).filter((k): k is MatrixCol => MATRIX_COLS.includes(k as MatrixCol)) : [];
    const order = [...new Set([...saved, ...MATRIX_COLS])];
    const key = raw.sort?.key;
    const sort: MatrixPrefs["sort"] =
      (key === "phase" || MATRIX_COLS.includes(key as MatrixCol)) && (raw.sort?.dir === "asc" || raw.sort?.dir === "desc") ? { key: key as MatrixSortKey, dir: raw.sort.dir } : null;
    return { order, sort };
  } catch {
    return fallback;
  }
}

export function NreProjectTable({ boardId }: { boardId: string }) {
  const [project, setProject] = useState<NreProject | null | undefined>(undefined);
  const [prefs, setPrefs] = useState<MatrixPrefs>(loadMatrixPrefs);
  const [dragCol, setDragCol] = useState<MatrixCol | null>(null);
  // 各類型明細表:每一類各自的搜尋字與排序(只在這個畫面,不記)。
  const [detailQuery, setDetailQuery] = useState<Record<string, string>>({});
  const [detailSort, setDetailSort] = useState<Record<string, NreDetailSort>>({});
  const savePrefs = (next: MatrixPrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(MATRIX_PREFS_KEY, JSON.stringify(next));
    } catch {
      // 瀏覽器不讓寫(私密模式等):這次照常動,只是不會記住。
    }
  };
  const placeNear = (key: MatrixCol, neighbor: MatrixCol, after: boolean) => {
    const rest = prefs.order.filter((k) => k !== key);
    rest.splice(rest.indexOf(neighbor) + (after ? 1 : 0), 0, key);
    savePrefs({ ...prefs, order: rest });
  };
  /** 點欄名:由小到大 → 由大到小 → 取消排序。 */
  const toggleSort = (key: MatrixSortKey) => {
    const cur = prefs.sort;
    savePrefs({ ...prefs, sort: !cur || cur.key !== key ? { key, dir: "asc" } : cur.dir === "asc" ? { key, dir: "desc" } : null });
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await getNreProject(boardId);
      if (!cancelled) setProject(result);
    })();
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  if (project === undefined) return <p className="text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>;
  if (project === null) return <p className="text-sm text-neutral-400 dark:text-neutral-500">找不到這個看板。</p>;

  const { summary, lines, phases } = project;
  const phaseName = (id: string | null) => (id === null ? WHOLE_PROJECT_LABEL : (phases.find((p) => p.id === id)?.name ?? ""));
  const hasProjectWide = lines.some((l) => l.phaseId === null);
  const linesOf = (category: (typeof NRE_CATEGORIES)[number]) => lines.filter((l) => l.category === category);
  const sumOf = (rows: typeof lines) => rows.reduce((t, l) => t + l.amount, 0);
  const pct = (n: number) => (summary.total > 0 ? `${((n / summary.total) * 100).toFixed(1)}%` : "—");
  const cell = "px-3 py-1.5 text-right tabular-nums";
  const money = (n: number) => (n === 0 ? "—" : formatMoney(n));
  const pctOfAll = (n: number) => (summary.total > 0 && n > 0 ? `${((n / summary.total) * 100).toFixed(1)}%` : "—");
  /** 一格:類別與合計是金額,「占全部報價」是這一列合計占整個專案的百分比。 */
  const cellOf = (key: MatrixCol, byCategory: Record<(typeof NRE_CATEGORIES)[number], number>, total: number, footer = false) => {
    const strong = footer ? "text-neutral-900 dark:text-neutral-50" : key === "total" ? "font-medium text-neutral-800 dark:text-neutral-100" : key === "share" ? "text-neutral-500 dark:text-neutral-400" : "text-neutral-700 dark:text-neutral-200";
    const text = key === "total" ? (footer ? formatMoney(total) : money(total)) : key === "share" ? (footer ? (summary.total > 0 ? "100%" : "—") : pctOfAll(total)) : money(byCategory[key]);
    return (
      <td key={key} className={`${cell} ${strong}`}>
        {text}
      </td>
    );
  };
  // 階段:依人力表上的起始日先後(沒有起始日的放最後);費用的欄位:數字大小,空的「—」不管怎麼排都放最後面。
  const startOf = (phaseId: string) => phases.find((p) => p.id === phaseId)?.startDate ?? "";
  const valueOfRow = (row: (typeof summary.rows)[number], key: MatrixSortKey): number | string | null => {
    if (key === "phase") return startOf(row.phaseId) || null;
    if (key === "total" || key === "share") return row.total > 0 ? row.total : null;
    return row.byCategory[key] > 0 ? row.byCategory[key] : null;
  };
  const sortedRows = prefs.sort
    ? [...summary.rows].sort((x, y) => {
        const a = valueOfRow(x, prefs.sort!.key);
        const b = valueOfRow(y, prefs.sort!.key);
        if (a === null && b === null) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        const c = typeof a === "string" || typeof b === "string" ? String(a).localeCompare(String(b)) : (a as number) - (b as number);
        return prefs.sort!.dir === "asc" ? c : -c;
      })
    : summary.rows;
  return (
    <div className="space-y-3">
      <p className="rounded-md border border-dashed border-neutral-300 p-2 text-xs text-neutral-500 dark:border-neutral-600 dark:text-neutral-400">
        這是整個專案(全部階段)的 NRE 合計,唯讀。要編輯、匯入或匯出報價單,請在上面選單一階段。
      </p>
      <HScrollPane className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table data-nre-matrix className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            <tr>
              <th className="px-3 py-2 text-left font-medium" title="階段依人力表上排的起始日先後排;點一下由早到晚、再點一下由晚到早、第三次回到原本的順序">
                <button type="button" data-nre-sort="phase" onClick={() => toggleSort("phase")} className="flex items-center gap-0.5 hover:text-neutral-800 dark:hover:text-neutral-100">
                  階段
                  <span data-sort-mark={prefs.sort?.key === "phase" ? prefs.sort.dir : undefined} className={prefs.sort?.key === "phase" ? "text-blue-600 dark:text-blue-400" : "text-neutral-300 dark:text-neutral-600"}>
                    {prefs.sort?.key === "phase" ? (prefs.sort.dir === "asc" ? "▲" : "▼") : "↕"}
                  </span>
                </button>
              </th>
              {prefs.order.map((key, index) => {
                const sorted = prefs.sort?.key === key ? prefs.sort.dir : null;
                const label = key === "total" ? "合計(元)" : key === "share" ? "占全部報價" : NRE_DISPLAY_LABELS[key];
                return (
                  <th
                    key={key}
                    data-nre-col={key}
                    draggable
                    onDragStart={() => setDragCol(key)}
                    onDragEnd={() => setDragCol(null)}
                    onDragOver={(e) => dragCol && dragCol !== key && e.preventDefault()}
                    onDrop={() => {
                      if (dragCol && dragCol !== key) placeNear(dragCol, key, prefs.order.indexOf(dragCol) < prefs.order.indexOf(key));
                      setDragCol(null);
                    }}
                    title={key === "share" ? "這一列的合計占整個專案所有報價的百分比" : "拖曳(或按兩側的箭頭)調整順序;點欄名排序"}
                    className={`group px-3 py-2 text-right font-medium ${dragCol === key ? "opacity-40" : ""}`}
                  >
                    <span className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        data-col-move="left"
                        disabled={index === 0}
                        onClick={() => placeNear(key, prefs.order[index - 1], false)}
                        aria-label={`${label}往左移`}
                        title="往左移"
                        className="px-0.5 text-neutral-300 opacity-0 hover:text-neutral-700 group-hover:opacity-100 disabled:invisible dark:text-neutral-600 dark:hover:text-neutral-200"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        data-col-sort={key}
                        onClick={() => toggleSort(key)}
                        title="點一下由小到大、再點一下由大到小、第三次取消排序"
                        className="flex items-center gap-0.5 hover:text-neutral-800 dark:hover:text-neutral-100"
                      >
                        {label}
                        <span data-sort-mark={sorted ?? undefined} className={sorted ? "text-blue-600 dark:text-blue-400" : "text-neutral-300 opacity-0 group-hover:opacity-100 dark:text-neutral-600"}>
                          {sorted === "asc" ? "▲" : sorted === "desc" ? "▼" : "↕"}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-col-move="right"
                        disabled={index === prefs.order.length - 1}
                        onClick={() => placeNear(key, prefs.order[index + 1], true)}
                        aria-label={`${label}往右移`}
                        title="往右移"
                        className="px-0.5 text-neutral-300 opacity-0 hover:text-neutral-700 group-hover:opacity-100 disabled:invisible dark:text-neutral-600 dark:hover:text-neutral-200"
                      >
                        ›
                      </button>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {sortedRows.map((row) => (
              <tr key={row.phaseId} data-nre-phase-row={row.phaseName}>
                <td className="px-3 py-1.5 text-neutral-800 dark:text-neutral-100">{row.phaseName}</td>
                {prefs.order.map((key) => cellOf(key, row.byCategory, row.total))}
              </tr>
            ))}
            {hasProjectWide && (
              <tr>
                <td className="px-3 py-1.5 text-neutral-800 dark:text-neutral-100">涵蓋整個專案</td>
                {prefs.order.map((key) => cellOf(key, summary.projectWide.byCategory, summary.projectWide.total))}
              </tr>
            )}
            {summary.rows.length === 0 && !hasProjectWide && (
              <tr>
                <td colSpan={MATRIX_COLS.length + 1} className="px-3 py-6 text-center text-neutral-400 dark:text-neutral-500">
                  這個看板還沒有預算階段。
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-neutral-300 font-semibold dark:border-neutral-600">
            <tr>
              <td className="px-3 py-2 text-neutral-900 dark:text-neutral-50">整個專案</td>
              {prefs.order.map((key) => cellOf(key, summary.byCategory, summary.total, true))}
            </tr>
          </tfoot>
        </table>
      </HScrollPane>

      <section data-nre-categories className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
          <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">各類別</h3>
        </header>
        <HScrollPane>
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-xs text-neutral-500 dark:text-neutral-400">
              <tr>
                <th className="px-3 py-1.5 text-left font-medium">類別</th>
                <th className="px-3 py-1.5 text-right font-medium">筆數</th>
                <th className="px-3 py-1.5 text-right font-medium">金額(元)</th>
                <th className="px-3 py-1.5 text-right font-medium">占全部報價</th>
                <th className="px-3 py-1.5 text-right font-medium">已進核准預算(元)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {NRE_CATEGORY_ROWS.map(({ key: c, label, categories }) => {
                const rows = categories.flatMap((x) => linesOf(x));
                return (
                  <tr key={c} data-nre-category-row={c}>
                    <td className="px-3 py-1.5 text-neutral-800 dark:text-neutral-100">{label}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-700 dark:text-neutral-200">{rows.length || "—"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-800 dark:text-neutral-100">{money(sumOf(rows))}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500 dark:text-neutral-400">{rows.length > 0 ? pct(sumOf(rows)) : "—"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-700 dark:text-neutral-200">
                      {money(rows.reduce((t, l) => t + (l.appliedAmount ?? 0), 0))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-neutral-300 font-semibold dark:border-neutral-600">
              <tr>
                <td className="px-3 py-2 text-neutral-900 dark:text-neutral-50">合計</td>
                <td className="px-3 py-2 text-right tabular-nums">{lines.length || "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(sumOf(lines))}</td>
                <td className="px-3 py-2 text-right tabular-nums">{lines.length > 0 ? "100%" : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(lines.reduce((t, l) => t + (l.appliedAmount ?? 0), 0))}</td>
              </tr>
            </tfoot>
          </table>
        </HScrollPane>
      </section>

      {NRE_CATEGORIES.map((c) => {
        const allRows = linesOf(c);
        if (allRows.length === 0) return null;
        const query = detailQuery[c] ?? "";
        const sort = detailSort[c] ?? null;
        const rows = viewNreDetail(
          allRows,
          { query, sort },
          (id) => ({ name: phaseName(id), start: id === null ? undefined : startOf(id) || undefined })
        );
        const filtered = rows.length !== allRows.length;
        /** 可以點的欄名:點一下由小到大、再點由大到小、第三次取消。 */
        const sortHead = (key: NreDetailKey, label: string, align: "left" | "right" = "left") => {
          const dir = sort?.key === key ? sort.dir : null;
          return (
            <th className={`px-3 py-1.5 font-medium ${align === "right" ? "text-right" : "text-left"}`}>
              <button
                type="button"
                data-nre-detail-sort={key}
                onClick={() => setDetailSort((prev) => ({ ...prev, [c]: nextNreDetailSort(prev[c] ?? null, key) }))}
                title="點一下由小到大、再點一下由大到小、第三次取消排序"
                className="inline-flex items-center gap-0.5 hover:text-neutral-800 dark:hover:text-neutral-100"
              >
                {label}
                <span data-sort-mark={dir ?? undefined} className={dir ? "text-blue-600 dark:text-blue-400" : "text-neutral-300 dark:text-neutral-600"}>
                  {dir === "asc" ? "▲" : dir === "desc" ? "▼" : "↕"}
                </span>
              </button>
            </th>
          );
        };
        const guide = NRE_CATEGORY_GUIDE[c];
        const isCommissioned = canCoverWholeProject(c);
        return (
          <section key={c} data-nre-detail={c} className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-3 py-2 dark:border-neutral-800">
              <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                {NRE_DISPLAY_LABELS[c]}明細{" "}
                <span className="ml-1 text-xs font-normal text-neutral-400 dark:text-neutral-500">
                  {filtered ? `${rows.length} / ${allRows.length} 筆` : `${allRows.length} 筆`}
                </span>
              </h3>
              <div className="flex items-center gap-3">
                <input
                  type="search"
                  data-nre-detail-search={c}
                  value={query}
                  onChange={(e) => setDetailQuery((prev) => ({ ...prev, [c]: e.target.value }))}
                  placeholder={`搜尋範圍、${guide.descriptionLabel}、${guide.vendorLabel}…`}
                  title="打幾個字就篩幾個字;空白隔開的每個詞都要出現(不分大小寫)"
                  className="w-56 rounded border border-neutral-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
                />
                <span className="text-sm font-medium tabular-nums text-neutral-800 dark:text-neutral-100">{formatMoney(sumOf(rows))}</span>
              </div>
            </header>
            <HScrollPane>
              <table className="w-full min-w-[960px] text-xs">
                <thead className="text-neutral-500 dark:text-neutral-400">
                  <tr>
                    {sortHead("phase", "範圍")}
                    {sortHead("subItem", "子項")}
                    {sortHead("subject", "會計科目")}
                    {sortHead("description", guide.descriptionLabel)}
                    {sortHead("vendor", guide.vendorLabel)}
                    {isCommissioned && sortHead("range", "時間範圍")}
                    {sortHead("basis", "估算基礎")}
                    {sortHead("quantity", guide.quantityLabel, "right")}
                    {sortHead("unitPrice", guide.unitPriceLabel, "right")}
                    {sortHead("amount", "金額(元)", "right")}
                    {sortHead("applied", "核准預算")}
                    {sortHead("note", "備註")}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={isCommissioned ? 12 : 11} className="px-3 py-4 text-center text-neutral-400 dark:text-neutral-500">
                        沒有符合「{query.trim()}」的明細。
                      </td>
                    </tr>
                  )}
                  {rows.map((l) => (
                    <tr key={l.id} data-nre-detail-row={l.id}>
                      <td className="whitespace-nowrap px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{phaseName(l.phaseId)}</td>
                      <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{l.subItemName || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{l.subject || "—"}</td>
                      <td className="px-3 py-1.5 text-neutral-800 dark:text-neutral-100">{l.description}</td>
                      <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{l.vendor || "—"}</td>
                      {isCommissioned && (
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-neutral-700 dark:text-neutral-200">{formatDateRange(l.startDate, l.endDate) || "—"}</td>
                      )}
                      <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-200">{l.basis || "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-neutral-700 dark:text-neutral-200">{l.quantity ?? "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-neutral-700 dark:text-neutral-200">{l.unitPrice !== null ? formatMoney(l.unitPrice) : "—"}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-neutral-800 dark:text-neutral-100">{formatMoney(l.amount)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {l.appliedAmount !== null ? (
                          <span className="text-green-600 dark:text-green-400">已進預算 {formatMoney(l.appliedAmount)}</span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">未進預算</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-500 dark:text-neutral-400">{l.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </HScrollPane>
          </section>
        );
      })}
    </div>
  );
}
