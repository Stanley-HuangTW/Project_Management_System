"use client";

import { useRouter } from "next/navigation";
import type { DependentSummary } from "@/lib/predecessorLink";
import { withWeekday } from "@/shared/lib/weekdayLabel";
import type { PredDrives } from "@/lib/scheduleExplain";
import { PredecessorTimeButton } from "./PredecessorTimeDialog";

/** 清單的一列:後續只有 DependentSummary;前置另外可以帶 Lag、決定了什麼日期、在哪個看板(見 RelatedPredecessor)。 */
type RelatedItem = DependentSummary & {
  lag?: number;
  drives?: PredDrives | null;
  note?: string | null;
  boardName?: string | null;
  boardId?: string | null;
};

/**
 * The "相關項目" list, in two parts so they can't be mistaken for each other:
 *  - 前置(此項目參照):what THIS item's Pred field points at — what it waits on;
 *  - 後續(以此為前置):who is scheduled off this item — what would move if its
 *    dates changed, or be cut loose if it were deleted.
 * The Pred field only shows the first, so without the second there is no way to
 * see the effect of changing this item.
 */
export function DependentItemsRow({
  dependents,
  predecessors = [],
  adjust,
  jump,
  className = "border-b border-neutral-100 dark:border-neutral-700 px-4 py-2.5",
}: {
  /** 後續:以這個項目為前置的項目。 */
  dependents: DependentSummary[];
  /** 前置:這個項目 Pred 欄指到的項目(在同一組裡找得到的)。 */
  predecessors?: RelatedItem[];
  /** 給了就能在前置那一列直接「調整時間」:本工作項是誰,確認畫面要列出它的時間變化。 */
  adjust?: { boardId: string; itemId: string; itemName: string };
  /** 給了名稱就能點:關掉這張卡片,跳到那個項目在甘特圖上的那一列(前置在別的看板就跳到那個看板的甘特圖)。 */
  jump?: { boardId: string; onClose: () => void };
  /** The row styling of whichever list this sits in. */
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="flex items-start justify-between gap-3">
        <span className="shrink-0 text-xs text-neutral-400 dark:text-neutral-500">相關項目</span>
        <div className="min-w-0 flex-1 space-y-2 text-right">
          <RelatedList
            title="前置(此項目參照)"
            kind="predecessors"
            items={predecessors}
            empty="沒有參照其他項目"
            adjust={adjust}
            jump={jump}
          />
          <RelatedList
            title="後續(以此為前置)"
            kind="dependents"
            items={dependents}
            empty="尚無項目以此為前置"
            jump={jump}
          />
        </div>
      </div>
    </div>
  );
}

/** 關掉卡片,跳到甘特圖上的那個項目。highlightAt 每次都不同:連點同一個項目也會再捲一次、再閃一次。 */
function jumpToGantt(router: ReturnType<typeof useRouter>, jump: { boardId: string; onClose: () => void }, d: RelatedItem) {
  jump.onClose();
  router.push(`/boards/${d.boardId ?? jump.boardId}?view=gantt&highlight=${d.itemId}&highlightAt=${Date.now()}`);
}

function RelatedList({
  title,
  kind,
  items,
  empty,
  adjust,
  jump,
}: {
  title: string;
  kind: "predecessors" | "dependents";
  items: RelatedItem[];
  empty: string;
  adjust?: { boardId: string; itemId: string; itemName: string };
  jump?: { boardId: string; onClose: () => void };
}) {
  const router = useRouter();
  return (
    <div data-related-list={kind}>
      <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
        {title}
        {items.length > 0 ? ` ${items.length}` : ""}
      </div>
      {items.length === 0 ? (
        <div className="text-sm text-neutral-500 dark:text-neutral-400">{empty}</div>
      ) : (
        <ul className="space-y-1">
          {items.map((d) => {
            // 這個前置決定了本項目的某個日期(開始日 / 完成日 / 約束日期):紅色標出來,寫清楚參照的是它的哪個時間。
            const driving = !!d.drives;
            return (
              <li
                key={d.itemId}
                data-related-driver={driving ? d.drives : undefined}
                className={`text-sm ${driving ? "font-medium text-red-600 dark:text-red-400" : "text-neutral-800 dark:text-neutral-100"}`}
              >
                {jump ? (
                  <button
                    type="button"
                    data-related-jump={d.itemId}
                    onClick={() => jumpToGantt(router, jump, d)}
                    title="跳到甘特圖上的這個工作項"
                    className="break-words text-right underline-offset-2 hover:underline"
                  >
                    {d.boardName ? <span className="mr-1 text-xs text-blue-500 dark:text-blue-400">〔{d.boardName}〕</span> : null}
                    {d.wbsCode} {d.name}
                  </button>
                ) : (
                  <span className="break-words">
                    {d.boardName ? <span className="mr-1 text-xs text-blue-500 dark:text-blue-400">〔{d.boardName}〕</span> : null}
                    {d.wbsCode} {d.name}
                  </span>
                )}
                <span
                  className={`ml-2 whitespace-nowrap text-xs ${driving ? "text-red-500 dark:text-red-400" : "text-neutral-500 dark:text-neutral-400"}`}
                >
                  {d.link ?? "未設 Link"}
                  {d.lag ? ` ${d.lag > 0 ? "+" : "−"} Lag ${Math.abs(d.lag)} 天` : ""}
                  {d.start && d.end ? `・${withWeekday(d.start)} → ${withWeekday(d.end)}` : ""}
                </span>
                {adjust && kind === "predecessors" && d.start && d.end ? (
                  <PredecessorTimeButton
                    boardId={adjust.boardId}
                    itemId={adjust.itemId}
                    itemName={adjust.itemName}
                    predecessor={{ itemId: d.itemId, name: d.name, wbsCode: d.wbsCode, start: d.start, end: d.end }}
                  />
                ) : null}
                {driving && d.note ? (
                  <div className="text-xs font-normal text-red-600 dark:text-red-400">← {d.note}</div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
