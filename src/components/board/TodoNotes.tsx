"use client";

import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { addTodoNote, deleteTodoNote, updateTodoNote } from "@/lib/actions/todoNote";
import { listChatBoardRefs } from "@/lib/actions/chat";
import type { BodyRef } from "@/lib/mentions";
import { TODO_NOTE_MAX, type TodoNoteRow } from "@/lib/todoNote";
import { noteRefCandidates, type NoteRefCandidate } from "@/lib/todoNoteRefs";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { useAssignableUsers } from "./AssigneeSelect";
import { RefText } from "./RefText";
import { RefTextarea } from "./RefTextarea";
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
export function TodoNotes({ boardId, target, notes, onChanged }: { boardId: string; target: TodoNoteTarget; notes: TodoNoteRow[]; onChanged: () => Promise<void> | void }) {
  const { notify, confirm } = useDialogs();
  // 備註裡 @ 的人選與 # 的工作項 / 風險清單:@ 用全公司人員,# 到第一次開編輯框才去讀這個看板的清單。
  const users = useAssignableUsers();
  const [candidates, setCandidates] = useState<NoteRefCandidate[] | null>(null);
  const [refs, setRefs] = useState<BodyRef[]>([]);
  const noteUsers = useMemo(() => users.map((u) => ({ id: u.id, name: u.name })), [users]);
  function loadCandidates() {
    if (candidates) return;
    setCandidates([]);
    void listChatBoardRefs(boardId).then((r) => setCandidates(r ? noteRefCandidates(r) : []));
  }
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
    setRefs([]);
    loadCandidates();
    setAdding(true);
  }

  function startEdit(note: TodoNoteRow) {
    setAdding(false);
    setDraft(note.text);
    setRefs(note.refs);
    loadCandidates();
    setEditingId(note.id);
  }

  function cancel() {
    setAdding(false);
    setEditingId(null);
    setDraft("");
    setRefs([]);
  }

  async function save() {
    if (busy) return;
    if (!draft.trim()) {
      cancel();
      return;
    }
    const ok = editingId
      ? await run(() => updateTodoNote(editingId, draft, refs), "無法儲存備註")
      : await run(() => addTodoNote(target, draft, refs), "無法新增備註");
    if (ok) cancel();
  }

  async function remove(note: TodoNoteRow) {
    const ok = await confirm("刪除這筆備註?", { title: "刪除備註", confirmLabel: "刪除", danger: true });
    if (ok) await run(() => deleteTodoNote(note.id), "無法刪除備註");
  }

  const editor = (
    <div className="mt-0.5">
      {/* 按鍵在外層接:選單開著時 Enter / Tab / Esc 已經由輸入框自己處理(Esc 只收選單),這裡只管 Ctrl+Enter 儲存與沒開選單時的 Esc 取消。 */}
      <div
        data-todo-note-input={target.todoId}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
      >
        <RefTextarea
          autoFocus
          rows={2}
          value={draft}
          onChange={(v) => setDraft(v.slice(0, TODO_NOTE_MAX))}
          refs={refs}
          onRefsChange={setRefs}
          users={noteUsers}
          candidates={candidates ?? []}
          placeholder="備註:記錄目前的狀態、處理結果(Ctrl+Enter 儲存,Esc 取消)"
          className="w-full resize-y rounded border border-neutral-300 px-2 py-1 text-xs outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
        />
      </div>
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
            <RefText body={note.text} users={noteUsers} refs={note.refs} boardId={boardId} className="min-w-0 flex-1 whitespace-pre-wrap break-words" />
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
