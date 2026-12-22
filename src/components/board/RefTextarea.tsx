"use client";

import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/shared/components/ui/Avatar";
import { activeTrigger, type BodyRef } from "@/lib/mentions";
import type { UserOption } from "@/shared/types/board";

/** 「#」選單裡的一筆:要引用的工作項或風險 / 議題。label 是選了之後寫進內文的名字(「#label」),sub 是選單上的小字說明。 */
export type RefCandidate = { kind: "item" | "risk"; id: string; label: string; sub: string };

const KIND_CHIP: Record<RefCandidate["kind"], string> = {
  item: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  risk: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
};

/**
 * 輸入框:打「@」挑人(提到他,對方會收到通知)、打「#」挑工作項或風險 / 議題(引用過去,內文裡變成可以點的連結)。
 * 選單用上下鍵選、Enter 或 Tab 確定、Esc 關掉(不會連帶關掉外面的視窗)。
 * 選過的「#」引用記在 refs 裡,送出時一起交給伺服器;內文裡把「#名字」刪掉,那一筆引用就自然失效。
 */
export function RefTextarea({
  value,
  onChange,
  refs,
  onRefsChange,
  users,
  candidates,
  placeholder,
  rows = 3,
  className,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  refs: BodyRef[];
  onRefsChange: (refs: BodyRef[]) => void;
  users: UserOption[];
  candidates: RefCandidate[];
  placeholder?: string;
  rows?: number;
  className?: string;
  autoFocus?: boolean;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  // 資源(工具、廠商)沒有帳號、不會收到通知,不能被提到。
  const mentionable = users.filter((u) => !u.isResource && !u.suspended);
  const trigger = activeTrigger(value, caret);
  const query = trigger?.query.toLowerCase() ?? "";
  type Option = { key: string; kind: "user"; user: UserOption } | { key: string; kind: "ref"; ref: RefCandidate };
  const options: Option[] =
    !trigger || trigger.at === dismissedAt
      ? []
      : trigger.trigger === "@"
        ? mentionable
            .filter((u) => u.name.toLowerCase().includes(query))
            .slice(0, 6)
            .map((user) => ({ key: `u:${user.id}`, kind: "user" as const, user }))
        : candidates
            .filter((c) => `${c.label} ${c.sub}`.toLowerCase().includes(query))
            .slice(0, 8)
            .map((ref) => ({ key: `r:${ref.kind}:${ref.id}`, kind: "ref" as const, ref }));
  const active = options[Math.min(highlight, options.length - 1)];

  // Esc 只收起選單:外面的視窗(Radix Dialog)是在 document 的捕捉階段聽 Esc,React 的 stopPropagation 擋不到,
  // 所以選單開著的時候,在更早的 window 捕捉階段就先接走這個 Esc。
  const pickerOpen = options.length > 0;
  const triggerAt = trigger?.at ?? null;
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setDismissedAt(triggerAt);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pickerOpen, triggerAt]);

  function insert(option: Option) {
    if (!trigger) return;
    const text = option.kind === "user" ? `@${option.user.name} ` : `#${option.ref.label} `;
    const next = `${value.slice(0, trigger.at)}${text}${value.slice(caret)}`;
    const position = trigger.at + text.length;
    onChange(next);
    if (option.kind === "ref" && !refs.some((r) => r.id === option.ref.id && r.kind === option.ref.kind)) {
      onRefsChange([...refs, { kind: option.ref.kind, id: option.ref.id, label: option.ref.label }]);
    }
    setCaret(position);
    setHighlight(0);
    // React 寫完新的內容之後再放游標,不然游標會跳到最後面。
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(position, position);
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (options.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (h + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (h - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      if (active) {
        e.preventDefault();
        insert(active);
      }
    }
  }

  return (
    <div className="relative">
      <textarea
        ref={textarea}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
          setHighlight(0);
          setDismissedAt(null);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
        onClick={(e) => setCaret(e.currentTarget.selectionStart)}
        placeholder={placeholder}
        rows={rows}
        className={className}
      />
      {options.length > 0 && (
        <ul data-ref-picker className="absolute left-2 top-full z-20 -mt-1 max-h-60 w-72 overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-800">
          {options.map((option, i) => (
            <li key={option.key}>
              <button
                type="button"
                data-ref-option={option.key}
                // onMouseDown 而不是 onClick:click 會先讓輸入框失焦、游標跟著不見。
                onMouseDown={(e) => {
                  e.preventDefault();
                  insert(option);
                }}
                onMouseEnter={() => setHighlight(i)}
                className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm ${
                  option.key === active?.key ? "bg-blue-50 dark:bg-blue-950" : "hover:bg-neutral-50 dark:hover:bg-neutral-700"
                }`}
              >
                {option.kind === "user" ? (
                  <>
                    <Avatar name={option.user.name} avatarUrl={option.user.avatarUrl} size={20} />
                    <span className="truncate text-neutral-700 dark:text-neutral-100">{option.user.name}</span>
                  </>
                ) : (
                  <>
                    <span className={`shrink-0 rounded px-1 text-[10px] ${KIND_CHIP[option.ref.kind]}`}>{option.ref.kind === "item" ? "工作項" : "風險/議題"}</span>
                    <span className="min-w-0 flex-1 truncate text-neutral-700 dark:text-neutral-100" title={option.ref.label}>
                      {option.ref.label}
                    </span>
                    <span className="shrink-0 text-[10px] text-neutral-400 dark:text-neutral-500">{option.ref.sub}</span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">輸入 @ 提到人(對方會收到通知)、輸入 # 引用工作項或風險 / 議題。</p>
    </div>
  );
}

export { KIND_CHIP };
