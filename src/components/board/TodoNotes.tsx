"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { addTodoNote, deleteTodoNote, updateTodoNote } from "@/lib/actions/todoNote";
import { TODO_NOTE_MAX, type TodoNoteRow } from "@/lib/todoNote";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { LinkifiedText } from "@/shared/components/ui/LinkifiedText";
import { localeDateTimeWithWeekday } from "@/shared/lib/weekdayLabel";

/** 備註屬於哪一種待辦事項:工作項的(要帶工作項 id)或風險 / 議題的。 */
export type TodoNoteTarget = { kind: "item"; itemId: string; todoId: string } | { kind: "risk"; todoId: string };

/** 改過內容(更新時間跟建立時間差超過一秒)才標「已修改」。 */
function wasEdited(note: TodoNoteRow): boolean {
  return new Date(note.updatedAt).getTime() - new Date(note.createdAt).getTime() > 1000;
}

/**
 * 待辦事項下面的「備註」:可以有很多筆,每一筆自己記更新時間與寫的人(改內容時更新那一筆的時間)。
 * 工作項與風險 / 議題的待辦事項共用。新增、改、刪之後呼叫 onChanged 讓上層重讀;失敗的提示在這裡跳。
 */
export function TodoNotes({ target, notes, onChanged }: { target: TodoNoteTarget; notes: TodoNoteRow[]; onChanged: () => Promise<void> | void }) {
  const { notify, confirm } = useDialogs();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<{ error?: string }>, failTitle: string): Promise<boolean> {
    setBusy(true);
    try {
      const result = await work();
      if (result.error) {
        await notify(result.error, { title: failTitle });
        return false;
      }
      await onChanged();
      return true;
    } finally {
      setBusy(false);
    }
  }

  function startAdd() {
    setEditingId(null);
    setDraft("");
    setAdding(true);
  }

  function startEdit(note: TodoNoteRow) {
    setAdding(false);
    setDraft(note.text);
    setEditingId(note.id);
  }

  function cancel() {
    setAdding(false);
    setEditingId(null);
    setDraft("");
  }

  async function save() {
    if (busy) return;
    if (!draft.trim()) {
      cancel();
      return;
    }
    const ok = editingId
      ? await run(() => updateTodoNote(editingId, draft), "無法儲存備註")
      : await run(() => addTodoNote(target, draft), "無法新增備註");
    if (ok) cancel();
  }

  async function remove(note: TodoNoteRow) {
    const ok = await confirm("刪除這筆備註?", { title: "刪除備註", confirmLabel: "刪除", danger: true });
    if (ok) await run(() => deleteTodoNote(note.id), "無法刪除備註");
  }

  const editor = (
    <div className="mt-0.5">
      <textarea
        autoFocus
        rows={2}
        value={draft}
        maxLength={TODO_NOTE_MAX}
        data-todo-note-input={target.todoId}
        placeholder="備註:記錄目前的狀態、處理結果(Ctrl+Enter 儲存,Esc 取消)"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            // 不然 Esc 會連整個視窗一起關掉。
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        }}
        className="w-full resize-y rounded border border-neutral-300 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
      />
      <div className="mt-0.5 flex justify-end gap-1">
        <button type="button" onClick={cancel} className="rounded px-2 py-0.5 text-[11px] text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
          取消
        </button>
        <button
          type="button"
          data-todo-note-save={target.todoId}
          disabled={busy || !draft.trim()}
          onClick={() => void save()}
          className="rounded bg-blue-600 px-2 py-0.5 text-[11px] text-white hover:bg-blue-700 disabled:opacity-50"
        >
          儲存
        </button>
      </div>
    </div>
  );

  return (
    <div data-todo-notes={target.todoId} className="mt-0.5 space-y-1">
      {notes.map((note) =>
        editingId === note.id ? (
          <div key={note.id}>{editor}</div>
        ) : (
          <div
            key={note.id}
            data-todo-note={note.id}
            className="group/note flex items-start gap-2 rounded bg-neutral-50 px-2 py-1 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
          >
            {/* 備註內容在前、佔滿左邊;更新時間與寫的人放在內容後面(右邊),兩行疊著,不跟內容擠在同一行。 */}
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">
              <LinkifiedText text={note.text} />
            </p>
            <div className="shrink-0 text-right text-[10px] leading-snug text-neutral-400 dark:text-neutral-500">
              <div data-todo-note-time={note.id}>
                {note.legacy ? "舊備註(更新時間不詳)" : `${localeDateTimeWithWeekday(note.updatedAt)}${wasEdited(note) ? "(已修改)" : ""}`}
              </div>
              {note.authorName && <div data-todo-note-author={note.id}>{note.authorName}</div>}
            </div>
            <span className="flex shrink-0 gap-0.5 text-neutral-400 opacity-0 group-hover/note:opacity-100 focus-within:opacity-100 dark:text-neutral-500">
              <button type="button" aria-label="修改這筆備註" title="修改" onClick={() => startEdit(note)} className="rounded p-0.5 hover:bg-neutral-200 hover:text-neutral-700 dark:hover:bg-neutral-700">
                <Pencil size={11} />
              </button>
              <button type="button" aria-label="刪除這筆備註" title="刪除" onClick={() => void remove(note)} className="rounded p-0.5 hover:bg-neutral-200 hover:text-red-600 dark:hover:bg-neutral-700">
                <Trash2 size={11} />
              </button>
            </span>
          </div>
        )
      )}
      {adding ? (
        editor
      ) : (
        <button
          type="button"
          onClick={startAdd}
          data-todo-note-add={target.todoId}
          className="flex items-center gap-0.5 text-[11px] text-neutral-300 hover:text-blue-600 dark:text-neutral-600"
        >
          <Plus size={11} />
          {notes.length === 0 ? "備註" : "新增備註"}
        </button>
      )}
    </div>
  );
}
