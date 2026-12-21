"use client";

import { useState } from "react";
import { ProtoPlanTable } from "./ProtoPlanTable";
import { ProtoTimelineView } from "./ProtoTimelineView";

/** 預算頁「樣機計畫」:兩個子分頁——樣機計畫(各產品各用途各階段幾台)與樣機時程(每台樣機的甘特圖與任務)。 */
export function ProtoSection({ boardId }: { boardId: string }) {
  const [sub, setSub] = useState<"plan" | "timeline">("plan");
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1 border-b border-neutral-200 dark:border-neutral-700" role="tablist">
        {(
          [
            ["plan", "樣機計畫"],
            ["timeline", "樣機時程"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={sub === id}
            data-proto-subtab={id}
            onClick={() => setSub(id)}
            className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${
              sub === id
                ? "border-blue-600 font-medium text-blue-700 dark:border-blue-400 dark:text-blue-300"
                : "border-transparent text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {sub === "plan" ? <ProtoPlanTable boardId={boardId} /> : <ProtoTimelineView boardId={boardId} />}
    </div>
  );
}
