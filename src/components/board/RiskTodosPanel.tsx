"use client";

import { TodoDoneStamp } from "./TodoDoneStamp";
import { localeDateTimeWithWeekday } from "@/shared/lib/weekdayLabel";
import { useEffect, useState } from "react";
import { CalendarPlus, GripVertical, Plus, Trash2, X } from "lucide-react";
import {
  addRiskTodo,
  deleteRiskTodo,
  listRiskTodos,
  listRiskTodoUnits,
  setRiskTodoUnits,
  reorderRiskTodos,
  setRiskTodoAssignee,
  setRiskTodoDueDate,
  renameRiskTodo,
  toggleRiskTodo,
  type RiskTodoRow,
} from "@/lib/actions/riskTodo";
import { AssigneeSelect, reasonText, useAssignableUsers, useSuggestedAssignee } from "./AssigneeSelect";
import { TodoNotes } from "./TodoNotes";
import { TodoTitle } from "./TodoTitle";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { MultiSelect } from "@/shared/components/ui/MultiSelect";
import { useCompletionTime } from "./CompletionTimeProvider";
import { SortableList } from "@/components/ui/SortableList";
import { describeDeadline, formatDueShort, taipeiClock, type DeadlineTone } from "@/lib/todoDeadline";
import { shortWithWeekday, withWeekday } from "@/shared/lib/weekdayLabel";
import { DateWeekdayHint } from "@/components/ui/DateWeekdayHint";

const TONE_CLASS: Record<DeadlineTone, string> = {
  overdue: "text-red-600",
  today: "text-orange-600",
  soon: "text-amber-600",
  later: "text-neutral-500 dark:text-neutral-400",
};

/**
 * 風險 / 議題的「待辦事項」:跟工作項的待辦事項(ChecklistTab)同一個樣子——勾完成、可以設期限,
 * 到期前一天、當天、逾期後各提醒一次。對話裡的訊息也可以直接轉成這裡的待辦事項。
 */
export function RiskTodosPanel({ boardId, riskId, onStats }: { boardId: string; riskId: string; /** 待辦事項有變動(讀進來、新增、勾選、刪除)就回報:共幾項、完成幾項,給分頁標題顯示。 */ onStats?: (stats: { total: number; done: number }) => void }) {
  const [todos, setTodos] = useState<RiskTodoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [dueText, setDueText] = useState("");
  const [editingDueId, setEditingDueId] = useState<string | null>(null);
  const { notify } = useDialogs();
  const askTime = useCompletionTime();
  // 台北的今天——期限是台北的日曆日,「逾期」「明天到期」都跟它比。
  const today = taipeiClock(new Date()).date;
  // 處理者:新增時預設是這一筆的負責人(文字裡 @ 了誰就是誰),可以改。
  const users = useAssignableUsers();
  // 協作單位的選項。
  const [unitOptions, setUnitOptions] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let cancelled = false;
    void listRiskTodoUnits().then((units) => {
      if (!cancelled) setUnitOptions(units.map((u) => ({ id: u.code, name: u.label })));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const assignee = useSuggestedAssignee({ kind: "risk", id: riskId }, text);

  async function refresh() {
    setTodos(await listRiskTodos(riskId));
  }

  useEffect(() => {
    if (!loading) onStats?.({ total: todos.length, done: todos.filter((t) => t.done).length });
    // onStats 每次渲染的身分都不同,只在待辦事項本身變了才回報。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, loading]);

  useEffect(() => {
    let cancelled = false;
    void listRiskTodos(riskId).then((rows) => {
      if (cancelled) return;
      setTodos(rows);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [riskId]);

  async function handleAdd() {
    if (!text.trim()) return;
    const result = await addRiskTodo(riskId, text, dueText || null, assignee.assigneeId || null);
    if (result.error) {
      await notify(result.error, { title: "無法新增" });
      return;
    }
    setText("");
    setDueText("");
    assignee.reset();
    await refresh();
  }

  async function changeAssignee(todoId: string, next: string) {
    setTodos((prev) => prev.map((t) => (t.id === todoId ? { ...t, assigneeId: next || null } : t)));
    const result = await setRiskTodoAssignee(todoId, next || null);
    if (result.error) await notify(result.error, { title: "無法更改處理者" });
    await refresh();
  }

  async function changeDue(todoId: string, due: string | null) {
    setEditingDueId(null);
    const result = await setRiskTodoDueDate(todoId, due);
    if (result.error) await notify(result.error, { title: "無法設定期限" });
    await refresh();
  }

  async function handleReorder(ids: string[]) {
    setTodos((prev) => ids.flatMap((id) => prev.find((t) => t.id === id) ?? []));
    const result = await reorderRiskTodos(riskId, ids);
    if (result.error) await notify(result.error, { title: "無法調整順序" });
    await refresh();
  }

  async function changeTitle(todoId: string, next: string) {
    const result = await renameRiskTodo(todoId, next);
    if (result.error) await notify(result.error, { title: "無法修改名稱" });
    await refresh();
  }

  async function handleToggle(todoId: string, done: boolean) {
    // 切成完成要先填工時;取消就不完成。
    const commit = done ? await askTime({ kind: "riskTodo", todoId }) : null;
    if (done && !commit) return;
    const result = await toggleRiskTodo(todoId, done);
    if (result.error) await notify(result.error, { title: "無法更改" });
    else await commit?.();
    await refresh();
  }

  async function toggleUnit(todoId: string, code: string) {
    const current = todos.find((t) => t.id === todoId)?.unitCodes ?? [];
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    setTodos((prev) => prev.map((t) => (t.id === todoId ? { ...t, unitCodes: next } : t)));
    const result = await setRiskTodoUnits(todoId, next);
    if (result.error) await notify(result.error, { title: "無法更改協作單位" });
    await refresh();
  }

  /** 協作單位的成員只填工時,不把待辦事項切成完成。 */
  async function logTime(todoId: string) {
    const commit = await askTime({ kind: "riskTodo", todoId }, { logOnly: true });
    await commit?.();
  }

  async function handleDelete(todoId: string) {
    const result = await deleteRiskTodo(todoId);
    if (result.error) await notify(result.error, { title: "無法刪除" });
    await refresh();
  }

  const doneCount = todos.filter((t) => t.done).length;

  return (
    <div data-risk-todos>
      {todos.length > 0 && (
        <p className="mb-3 text-xs text-neutral-400 dark:text-neutral-500">
          {doneCount} / {todos.length} 已完成
        </p>
      )}
      {loading && <p className="text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>}
      {!loading && todos.length === 0 && <p className="mb-3 text-sm text-neutral-400 dark:text-neutral-500">尚無待辦事項</p>}
      <div className="mb-4 space-y-1.5">
        <SortableList items={todos} handle onReorder={(ids) => void handleReorder(ids)}>
          {(t, handleProps) => (
          // 用格線排:標題在第 3 欄,備註放在下一列、從標題那一欄一路延伸到最右邊(跟處理者、期限、刪除鈕的右緣對齊),
          // 備註才不會只佔標題那一欄的寬度。
          <div data-risk-todo={t.id} className="group grid grid-cols-[auto_auto_minmax(0,1fr)_auto_auto_auto] items-start gap-x-2 rounded px-1 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-800">
            <button
              type="button"
              {...handleProps}
              data-todo-handle={t.id}
              title="拖曳調整順序"
              aria-label={`拖曳調整「${t.text}」的順序`}
              className="shrink-0 cursor-grab touch-none rounded p-0.5 text-neutral-300 hover:text-neutral-500 dark:text-neutral-600 dark:hover:text-neutral-300"
            >
              <GripVertical size={14} />
            </button>
            <input
              type="checkbox"
              checked={t.done}
              disabled={!t.canComplete}
              title={t.canComplete ? undefined : "只有負責人可以勾完成(管理者可以代勾)"}
              onChange={(e) => void handleToggle(t.id, e.target.checked)}
              className="shrink-0 disabled:cursor-not-allowed"
            />
            <div className="min-w-0">
              <TodoTitle todoId={t.id} value={t.text} done={t.done} onSave={(next) => changeTitle(t.id, next)} />
              <p data-todo-created className="text-[10px] text-neutral-400 dark:text-neutral-500">
                建立・{localeDateTimeWithWeekday(t.createdAt)}
              </p>
              <TodoDoneStamp done={t.done} doneAt={t.doneAt} doneByName={t.doneByName} />
              <div data-todo-units={t.id} className="mt-0.5 flex items-center gap-2">
                <span className="shrink-0 text-[11px] text-neutral-400 dark:text-neutral-500">協作單位</span>
                <div className="flex w-44 min-w-0">
                  <MultiSelect
                    options={unitOptions}
                    selectedIds={new Set(t.unitCodes)}
                    placeholder="無"
                    searchPlaceholder="搜尋單位"
                    noMatchText="找不到這個單位"
                    emptyText="沒有單位"
                    summaryLimit={99}
                    onToggle={(code) => void toggleUnit(t.id, code)}
                  />
                </div>
                {t.canLogTime && (
                  <button
                    type="button"
                    data-todo-log-time={t.id}
                    onClick={() => void logTime(t.id)}
                    title="你是協作單位的成員:填你花在這一筆的工時(不會切成完成)"
                    className="shrink-0 rounded border border-neutral-300 px-1.5 py-0.5 text-[11px] text-blue-600 hover:bg-blue-50 dark:border-neutral-600 dark:hover:bg-neutral-800"
                  >
                    填工時
                  </button>
                )}
              </div>
            </div>
            <AssigneeSelect
              value={t.assigneeId ?? ""}
              users={users}
              onChange={(v) => void changeAssignee(t.id, v)}
              disabled={!t.canManage}
              title={t.canManage ? undefined : "只有 PMD、Project Leader(與管理者)可以改處理者"}
              data-todo-assignee={t.id}
            />
            {editingDueId === t.id ? (
              <span className="flex shrink-0 items-center gap-1">
                <input
                  type="date"
                  autoFocus
                  defaultValue={t.dueDate ?? ""}
                  onChange={(e) => e.target.value && void changeDue(t.id, e.target.value)}
                  onBlur={() => setEditingDueId(null)}
                  className="rounded border border-neutral-300 px-1 py-0.5 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
                />
                <DateWeekdayHint value={t.dueDate} />
                {t.dueDate && (
                  <button
                    type="button"
                    // onMouseDown:輸入框的 onBlur 會先把編輯狀態收掉,click 就來不及了。
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void changeDue(t.id, null);
                    }}
                    className="text-neutral-400 hover:text-red-600"
                    aria-label="清除期限"
                    title="清除期限"
                  >
                    <X size={13} />
                  </button>
                )}
              </span>
            ) : t.dueDate ? (
              <button
                type="button"
                onClick={() => setEditingDueId(t.id)}
                title={`期限 ${withWeekday(t.dueDate)}(點一下修改)`}
                className={`shrink-0 whitespace-nowrap rounded px-1 text-xs tabular-nums hover:bg-neutral-100 dark:hover:bg-neutral-700 ${
                  t.done ? "text-neutral-400 dark:text-neutral-500" : TONE_CLASS[describeDeadline(today, t.dueDate).tone]
                }`}
              >
                {shortWithWeekday(formatDueShort(t.dueDate), t.dueDate)}
                {!t.done && `・${describeDeadline(today, t.dueDate).text}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEditingDueId(t.id)}
                className="shrink-0 text-neutral-300 opacity-0 hover:text-blue-600 group-hover:opacity-100 dark:text-neutral-600"
                aria-label="設定期限"
                title="設定期限(到期前一天、當天、逾期會提醒)"
              >
                <CalendarPlus size={14} />
              </button>
            )}
            {t.canManage && (
              <button
                type="button"
                onClick={() => void handleDelete(t.id)}
                className="shrink-0 text-neutral-300 opacity-0 hover:text-red-600 group-hover:opacity-100 dark:text-neutral-600"
                aria-label="刪除"
              >
                <Trash2 size={14} />
              </button>
            )}
            <div className="col-span-4 col-start-3 row-start-2 min-w-0">
              <TodoNotes boardId={boardId} target={{ kind: "risk", todoId: t.id }} notes={t.notes} onChanged={refresh} />
            </div>
          </div>
          )}
        </SortableList>
      </div>
      <div className="flex items-center gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void handleAdd()}
          placeholder="+ 新增待辦事項"
          className="flex-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
        />
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300" title="選填:到期前一天、當天、逾期會提醒這一筆的負責人與新增的人">
          期限
          <input
            type="date"
            value={dueText}
            onChange={(e) => setDueText(e.target.value)}
            className="rounded border border-neutral-300 px-1 py-0.5 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
          />
          <DateWeekdayHint value={dueText} />
        </label>
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300" title={reasonText(assignee.reason) ?? "處理者:這個待辦事項由誰完成"}>
          處理者
          <AssigneeSelect value={assignee.assigneeId} users={users} onChange={assignee.choose} data-new-todo-assignee="" />
        </label>
        <button
          type="button"
          onClick={() => void handleAdd()}
          disabled={!text.trim()}
          className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Plus size={14} /> 新增
        </button>
      </div>
    </div>
  );
}
