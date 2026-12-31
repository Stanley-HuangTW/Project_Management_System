/**
 * 待辦事項 / 工作項切成完成時的工時填寫:把總時數從完成那一天往前攤,每天最多「每日工時」,
 * 扣掉那天自己已經登記的時數。畫面預覽與伺服器檢查共用。
 */
import { isNonWorkingDay, toIsoDate } from "@/shared/lib/workday";
import { doneStatusTarget } from "@/lib/progressDoneStatus";
import { getStatusOptions } from "@/shared/types/column";

/** 一次最多填幾小時。 */
export const MAX_COMPLETION_HOURS = 400;
/** 往前最多找幾天(日曆天)。 */
export const COMPLETION_LOOKBACK_DAYS = 370;

export type SpreadRow = { date: string; hours: number; already: number };

/**
 * 從 endDate 往前攤:完成那天一定可以排(即使是假日),更早的日子跳過週末與公司假日;
 * 已經登記滿的日子跳過。回傳依日期由舊到新,unallocated 是排不下的時數。
 */
export function spreadBackwards(input: {
  endDate: string;
  hours: number;
  hoursPerDay: number;
  logged: Record<string, number>;
  holidays: Set<string>;
}): { rows: SpreadRow[]; unallocated: number } {
  const { endDate, hoursPerDay, logged, holidays } = input;
  // 以 0.25 小時為單位用整數算,避免小數誤差。
  let remaining = Math.max(0, Math.round(input.hours * 4));
  const rows: SpreadRow[] = [];
  const date = new Date(`${endDate}T00:00:00Z`);
  for (let i = 0; i < COMPLETION_LOOKBACK_DAYS && remaining > 0; i++) {
    const iso = toIsoDate(date);
    if (i === 0 || !isNonWorkingDay(date, holidays)) {
      const already = logged[iso] ?? 0;
      const take = Math.min(remaining, Math.max(0, Math.floor((hoursPerDay - already) * 4)));
      if (take > 0) {
        rows.push({ date: iso, hours: take / 4, already });
        remaining -= take;
      }
    }
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return { rows: rows.reverse(), unallocated: remaining / 4 };
}

/**
 * 批次:每個工作項各自的時數依序往前攤,前面排掉的時間後面的就不能再用。
 */
export function spreadMany(input: {
  endDate: string;
  hours: number[];
  hoursPerDay: number;
  logged: Record<string, number>;
  holidays: Set<string>;
}): { rows: SpreadRow[]; unallocated: number }[] {
  const logged = { ...input.logged };
  return input.hours.map((hours) => {
    const result = spreadBackwards({ ...input, hours, logged });
    for (const row of result.rows) logged[row.date] = (logged[row.date] ?? 0) + row.hours;
    return result;
  });
}

type BoardLike = {
  columns: { id: string; type: string; name: string; options: unknown }[];
  progressColumnId: string | null;
  reportStatusColumnId: string | null;
  reportDoneOptionIds: string[];
  items: { id: string; name: string; cellValues: { columnId: string; value: unknown }[] }[];
};

/**
 * 這次的儲存格修改是不是把工作項「切成完成」:狀態欄選到完成的選項,或進度填到 100%。
 * 本來就完成的(狀態已是完成,或進度本來就 100%)不算。
 */
export function completingItem(
  board: BoardLike,
  edit: { itemId: string; columnId: string; before: unknown; after: unknown }
): { viaProgress: boolean; itemName: string; statusLabel: string | null } | null {
  const item = board.items.find((i) => i.id === edit.itemId);
  if (!item) return null;
  const target = doneStatusTarget(board.columns, board.reportStatusColumnId, board.reportDoneOptionIds);
  const isDone = (value: unknown) => !!target && typeof value === "string" && target.doneOptionIds.includes(value);
  const statusDone = isDone(item.cellValues.find((c) => c.columnId === target?.columnId)?.value);
  if (statusDone) return null;

  const progress = item.cellValues.find((c) => c.columnId === board.progressColumnId)?.value;
  const progressDone = typeof progress === "number" && progress >= 1;

  if (target && edit.columnId === target.columnId) {
    return isDone(edit.after) && !progressDone ? { viaProgress: false, itemName: item.name, statusLabel: null } : null;
  }
  if (edit.columnId === board.progressColumnId && typeof edit.after === "number" && edit.after >= 1) {
    if (progressDone) return null;
    const column = board.columns.find((c) => c.id === target?.columnId);
    const statusLabel = target ? (getStatusOptions(column?.options).find((o) => o.id === target.optionId)?.label ?? "完成") : null;
    return { viaProgress: true, itemName: item.name, statusLabel };
  }
  return null;
}
