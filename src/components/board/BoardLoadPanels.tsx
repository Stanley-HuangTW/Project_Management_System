"use client";

import { useEffect, useState } from "react";
import { loadBoardLoadPanels } from "@/lib/actions/boardLoad";
import { WorkloadDetailSection } from "@/components/dashboard/WorkloadDetailSection";
import { ProtoUsageSection } from "@/components/dashboard/ProtoUsageSection";
import type { BoardWithData } from "@/shared/types/board";

/**
 * 甘特圖下方的負載區:儀表板的「成員工作量明細」與「樣機使用時程」,只看這塊看板。
 * 展開每個人 / 每台樣機看工作事項、切換日 / 週 / 月、點長條調整時間與百分比,跟儀表板一樣。
 * 看板資料變了(拖曳甘特、改分配之後重新整理)就重讀。
 */
export function BoardLoadPanels({ board }: { board: BoardWithData }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadBoardLoadPanels>> | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void loadBoardLoadPanels(board.id).then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [board]);

  if (data === undefined) return <p className="mt-4 text-xs text-neutral-400 dark:text-neutral-500">人員與樣機負載載入中...</p>;
  if (data === null) return null;

  return (
    <div data-board-load-panels className="mt-4 space-y-4">
      {data.users.length > 0 && (
        <WorkloadDetailSection
          users={data.users}
          tasksByUser={data.tasksByUser}
          weeks={data.weeks}
          weeklyLoadByUser={data.weeklyLoadByUser}
          threshold={data.threshold}
          canCreateSubtask={data.canCreateSubtask}
          parentTaskTree={data.parentTaskTree}
          allUsers={data.allUsers}
          currentUserId={data.currentUserId}
          userRole={data.userRole}
        />
      )}
      {data.proto.machines.length > 0 && (
        <ProtoUsageSection
          title={`樣機使用時程(${data.proto.machines.length} 台使用中)`}
          machines={data.proto.machines}
          idle={data.proto.idle}
          tasksByMachine={data.proto.tasksByMachine}
          weeks={data.weeks}
          dailyLoadByMachine={data.proto.dailyLoadByMachine}
          colors={data.threshold}
          showBoardName={false}
        />
      )}
    </div>
  );
}
