"use client";

import { REF_ITEM_TABS } from "@/lib/chatLinks";
import type { ItemDetailTab } from "@/shared/lib/itemEvents";

/**
 * 引用工作項時,項目視窗要開哪個分頁:更新、檔案、連結、活動紀錄、項目卡片、待辦事項、工時與費用。
 * 點分頁名稱選;不搶輸入框的焦點(# 選單開著時,選完分頁還能接著用鍵盤挑項目)。
 * 只對工作項有效;風險、議題沒有分頁。
 */
export function RefTabChips({ tab, onChange, className = "" }: { tab: ItemDetailTab; onChange: (tab: ItemDetailTab) => void; className?: string }) {
  return (
    <div data-ref-tab-chips className={`flex flex-wrap items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400 ${className}`}>
      <span className="mr-1">引用工作項時開啟:</span>
      {REF_ITEM_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          data-ref-tab={t.id}
          aria-pressed={tab === t.id}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(t.id)}
          className={`rounded-full border px-2 py-0.5 ${
            tab === t.id
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-neutral-300 text-neutral-600 hover:border-blue-400 hover:text-blue-700 dark:border-neutral-600 dark:text-neutral-300 dark:hover:text-blue-300"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
