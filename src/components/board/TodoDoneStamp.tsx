import { localeDateTimeWithWeekday } from "@/shared/lib/weekdayLabel";

/** 完成的待辦事項名稱下面的一行:誰、什麼時候切成完成。沒紀錄就不顯示。 */
export function TodoDoneStamp({ done, doneAt, doneByName }: { done: boolean; doneAt: Date | string | null; doneByName: string | null }) {
  if (!done || !doneAt) return null;
  return (
    <p data-todo-done-stamp className="text-[10px] text-neutral-400 dark:text-neutral-500">
      ✓ {doneByName ?? "(已刪除的使用者)"} 完成・{localeDateTimeWithWeekday(doneAt)}
    </p>
  );
}
