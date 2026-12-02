"use client";

import { useRef, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { formatMoney } from "@/lib/cost";
import type { BreakdownRow } from "@/lib/actions/budget";

/**
 * 滑鼠移到數字上,旁邊浮出細項與費用(Radix Popover 用 hover 開關:浮到 body 上,不會被表格的捲動區裁掉)。
 * content 是 null 就只是原本的數字,不加任何東西。
 */
export function HoverDetail({ content, children, testId }: { content: ReactNode | null; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (content === null) return <>{children}</>;

  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), 120);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 150);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <span data-hover-detail={testId} onMouseEnter={show} onMouseLeave={hide} className="cursor-help border-b border-dotted border-neutral-400 dark:border-neutral-500">
          {children}
        </span>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onMouseEnter={show}
          onMouseLeave={hide}
          data-hover-detail-content={testId}
          className="z-50 max-h-80 w-96 max-w-[92vw] overflow-auto rounded-lg border border-neutral-200 bg-white p-3 text-xs text-neutral-700 shadow-lg dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
        >
          {content}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** 一段細項:標題、(有階段就分組的)項目與費用、合計。 */
export function BreakdownList({
  title,
  note,
  rows,
  emptyText,
  action,
  showShare,
}: {
  title: string;
  note?: string;
  rows: BreakdownRow[];
  emptyText?: string;
  /** 每一列最後面的按鈕(例如 NRE 報價的「帶入」)。 */
  action?: (row: BreakdownRow) => ReactNode;
  /** 每個階段(分組)與每一列各占這一段合計的百分比,例如「EVT1 480,000(31.1%)」。 */
  showShare?: boolean;
}) {
  const groups: { name: string | null; rows: BreakdownRow[] }[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.name === r.group) last.rows.push(r);
    else groups.push({ name: r.group, rows: [r] });
  }
  const total = rows.reduce((t, r) => t + r.amount, 0);
  const pct = (n: number) => (showShare && total > 0 ? `${((n / total) * 100).toFixed(1)}%` : null);
  return (
    <div data-breakdown-list className="space-y-1">
      {title && (
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium text-neutral-800 dark:text-neutral-100">{title}</span>
          {rows.length > 0 && <span className="tabular-nums font-medium">{formatMoney(total)}</span>}
        </div>
      )}
      {note && <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{note}</p>}
      {rows.length === 0 ? (
        <p className="text-[11px] text-neutral-400 dark:text-neutral-500">{emptyText ?? "沒有細項"}</p>
      ) : (
        groups.map((g, gi) => (
          <div key={gi}>
            {g.name && (
              <div className="mt-1 flex justify-between border-b border-neutral-100 pb-0.5 text-[11px] font-medium text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <span>{g.name}</span>
                <span className="tabular-nums">
                  {formatMoney(g.rows.reduce((t, r) => t + r.amount, 0))}
                  {pct(g.rows.reduce((t, r) => t + r.amount, 0)) && (
                    <span data-share-group className="ml-1.5 text-blue-600 dark:text-blue-400">
                      {pct(g.rows.reduce((t, r) => t + r.amount, 0))}
                    </span>
                  )}
                </span>
              </div>
            )}
            {g.rows.map((r, i) => (
              <div key={i} data-breakdown-row className="flex items-start justify-between gap-3 py-0.5">
                <span className="min-w-0">
                  <span className="break-words">{r.label}</span>
                  {r.detail && <span className="block text-[11px] text-neutral-400 dark:text-neutral-500">{r.detail}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">{formatMoney(r.amount)}</span>
                  {pct(r.amount) && (
                    <span data-share-row className="w-12 text-right text-[11px] tabular-nums text-neutral-400 dark:text-neutral-500">
                      {pct(r.amount)}
                    </span>
                  )}
                  {action?.(r)}
                </span>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
