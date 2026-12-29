"use client";

import * as Popover from "@radix-ui/react-popover";
import { ArrowDown, ArrowUp, ListFilter } from "lucide-react";
import { describeFilter, isFilterActive, type ColumnFilter, type FilterKind, type SortDir } from "@/lib/bomFilter";

export type FilterOption = { value: string; label: string };

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-1 text-sm text-neutral-900 outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100";

const emptyFilter = (kind: FilterKind): ColumnFilter => {
  switch (kind) {
    case "text":
      return { kind, text: "", blank: false };
    case "range":
      return { kind, min: null, max: null };
    case "date":
      return { kind, from: null, to: null };
    case "values":
      return { kind, values: [] };
    case "has":
      return { kind, has: true };
  }
};

const toNumber = (text: string): number | null => (text.trim() === "" || !Number.isFinite(Number(text)) ? null : Number(text));

/**
 * 表頭上的篩選鈕:按開來,依欄位的型別填條件(文字:包含 / 只看空白;數字:最小~最大;日期:從~到;
 * 下拉選單 / 人員 / 幣別:挑值;勾選與檔案附件:有 / 沒有)。填了立刻篩,不用另外按確定。
 * 這個欄位有條件時,鈕變藍色,滑上去會說條件是什麼。
 */
export function BomColumnFilter({
  colKey,
  label,
  kind,
  value,
  options = [],
  onChange,
  sort = null,
  onSort,
  sortable = true,
  sortHint = "只排同一層的列,子項目仍跟著它的上層。空白的排最後。",
}: {
  /** 排序按鈕下面那一行說明。 */
  sortHint?: string;
  /** 這個欄位現在的排序方向;沒有排序是 null。 */
  sort?: SortDir | null;
  /** 設定排序(再按一次同一個方向就取消);不給就沒有排序區。 */
  onSort?: (dir: SortDir | null) => void;
  sortable?: boolean;
  colKey: string;
  label: string;
  kind: FilterKind;
  value: ColumnFilter | undefined;
  /** 挑值用的選項(這個欄位現在有哪些值)。 */
  options?: FilterOption[];
  onChange: (next: ColumnFilter | undefined) => void;
}) {
  const active = isFilterActive(value);
  const current = value && value.kind === kind ? value : emptyFilter(kind);
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const set = (next: ColumnFilter) => onChange(isFilterActive(next) || next.kind === "has" ? next : undefined);

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          data-bom-filter-btn={colKey}
          data-active={active ? "true" : undefined}
          data-sorted={sort ?? undefined}
          title={
            [sort ? `排序:${sort === "asc" ? "升冪" : "降冪"}` : "", active && value ? `篩選中:${describeFilter(value, labelOf)}` : ""].filter(Boolean).join(";") ||
            `排序與篩選「${label}」`
          }
          aria-label={`排序與篩選${label}`}
          className={`ml-1 inline-flex shrink-0 items-center rounded p-0.5 align-middle ${
            active || sort
              ? "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-200"
              : "text-neutral-300 hover:bg-neutral-200 hover:text-neutral-600 dark:text-neutral-600 dark:hover:bg-neutral-700 dark:hover:text-neutral-300"
          }`}
        >
          {sort === "asc" ? <ArrowUp size={12} /> : sort === "desc" ? <ArrowDown size={12} /> : <ListFilter size={12} />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-bom-filter-panel={colKey}
          align="start"
          sideOffset={6}
          className="z-[70] w-64 space-y-3 rounded-lg border border-neutral-200 bg-white p-3 text-sm text-neutral-800 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
        >
          {sortable && onSort && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">排序「{label}」</p>
              <div className="flex gap-2" role="radiogroup">
                {(
                  [
                    ["asc", "升冪", ArrowUp],
                    ["desc", "降冪", ArrowDown],
                  ] as const
                ).map(([dir, text, Icon]) => (
                  <button
                    key={dir}
                    type="button"
                    role="radio"
                    data-bom-sort={dir}
                    aria-checked={sort === dir}
                    onClick={() => onSort(sort === dir ? null : dir)}
                    className={`flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-sm ${
                      sort === dir
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-neutral-300 hover:bg-neutral-50 dark:border-neutral-600 dark:hover:bg-neutral-800"
                    }`}
                  >
                    <Icon size={13} /> {text}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-neutral-400 dark:text-neutral-500">{sortHint}</p>
            </div>
          )}

          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">篩選「{label}」</p>

          {current.kind === "text" && (
            <div className="space-y-2">
              <input
                autoFocus
                data-bom-filter-text
                value={current.text}
                disabled={current.blank}
                onChange={(e) => set({ ...current, text: e.target.value })}
                placeholder="包含這些字(空白隔開多個,都要有)"
                className={inputClass}
              />
              <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
                <input type="checkbox" checked={current.blank} onChange={(e) => set({ ...current, blank: e.target.checked })} />
                只看空白的
              </label>
            </div>
          )}

          {current.kind === "range" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                最小
                <input
                  autoFocus
                  data-bom-filter-min
                  type="number"
                  value={current.min ?? ""}
                  onChange={(e) => set({ ...current, min: toNumber(e.target.value) })}
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                最大
                <input
                  data-bom-filter-max
                  type="number"
                  value={current.max ?? ""}
                  onChange={(e) => set({ ...current, max: toNumber(e.target.value) })}
                  className={inputClass}
                />
              </label>
            </div>
          )}

          {current.kind === "date" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                從
                <input type="date" value={current.from ?? ""} onChange={(e) => set({ ...current, from: e.target.value || null })} className={inputClass} />
              </label>
              <label className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                到
                <input type="date" value={current.to ?? ""} onChange={(e) => set({ ...current, to: e.target.value || null })} className={inputClass} />
              </label>
            </div>
          )}

          {current.kind === "values" && (
            <div data-bom-filter-values className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {options.length === 0 && <p className="text-xs text-neutral-400 dark:text-neutral-500">這個欄位還沒有任何值。</p>}
              {options.map((o) => (
                <label key={o.value} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    data-bom-filter-value={o.value}
                    checked={current.values.includes(o.value)}
                    onChange={(e) =>
                      set({
                        ...current,
                        values: e.target.checked ? [...current.values, o.value] : current.values.filter((v) => v !== o.value),
                      })
                    }
                  />
                  <span className="min-w-0 truncate">{o.label}</span>
                </label>
              ))}
            </div>
          )}

          {current.kind === "has" && (
            <div className="flex gap-2" role="radiogroup">
              {(
                [
                  [true, "有"],
                  [false, "沒有"],
                ] as const
              ).map(([has, text]) => (
                <button
                  key={text}
                  type="button"
                  role="radio"
                  aria-checked={!!value && current.has === has}
                  onClick={() => set({ kind: "has", has })}
                  className={`flex-1 rounded-md border px-2 py-1 text-sm ${
                    value && current.has === has
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-neutral-300 hover:bg-neutral-50 dark:border-neutral-600 dark:hover:bg-neutral-800"
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              data-bom-filter-clear
              disabled={!active}
              onClick={() => onChange(undefined)}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              清除這個欄位的篩選
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
