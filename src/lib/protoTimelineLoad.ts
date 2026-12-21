import { prisma } from "@/shared/lib/prisma";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";
import { getItemDateRange } from "@/lib/gantt";
import type { ProtoMachineView } from "@/lib/actions/protoPlan";
import type { ProtoTimelineMachine } from "@/lib/protoSchedule";

/**
 * 樣機時程的資料:每台樣機底下是使用它的工作項,起訖日照看板上的甘特圖(開始日 + 工期)算,負責人取人員分配。
 * machines 要是呼叫的人已經查過權限、只含看得到的工作項的那份(getProtoPlanView 出的)。唯讀。
 */
export async function loadProtoTimeline(
  boardId: string,
  machines: ProtoMachineView[],
  phases: { id: string; name: string; color: string }[]
): Promise<ProtoTimelineMachine[]> {
  const itemIds = [...new Set(machines.flatMap((m) => m.items.map((i) => i.id)))];
  const [boardConfig, itemRows, holidays] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, select: { ganttStartColumnId: true, ganttDurationColumnId: true, ganttDurationMode: true } }),
    itemIds.length > 0
      ? prisma.item.findMany({
          where: { id: { in: itemIds }, boardId, deletedAt: null },
          select: { id: true, cellValues: true, assignments: { select: { user: { select: { name: true } } } } },
        })
      : Promise.resolve([]),
    listHolidays(),
  ]);
  const holidaySet = toHolidaySet(holidays);
  const taskOf = new Map(
    itemRows.map((row) => {
      const range =
        boardConfig?.ganttStartColumnId && boardConfig.ganttDurationColumnId
          ? getItemDateRange(row, boardConfig.ganttStartColumnId, boardConfig.ganttDurationColumnId, boardConfig.ganttDurationMode, holidaySet)
          : null;
      return [
        row.id,
        {
          assignees: row.assignments.map((a) => a.user.name),
          startDate: range ? range.start.toISOString().slice(0, 10) : null,
          endDate: range ? range.end.toISOString().slice(0, 10) : null,
        },
      ] as const;
    })
  );
  return machines.map((m) => ({
    phaseId: m.phaseId,
    phaseName: phases.find((p) => p.id === m.phaseId)?.name ?? "",
    phaseColor: phases.find((p) => p.id === m.phaseId)?.color ?? "",
    product: m.product,
    unit: m.unit,
    label: m.label,
    tasks: m.items.map((i) => ({ name: i.name, assignees: taskOf.get(i.id)?.assignees ?? [], startDate: taskOf.get(i.id)?.startDate ?? null, endDate: taskOf.get(i.id)?.endDate ?? null })),
  }));
}
