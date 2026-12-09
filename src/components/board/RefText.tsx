"use client";

import Link from "next/link";
import { splitMentions, splitRefs, type BodyRef, type MentionCandidate } from "@/lib/mentions";
import { KIND_CHIP } from "./RefTextarea";
import { LinkifiedText } from "@/shared/components/ui/LinkifiedText";

/**
 * 內文:「@名字」標成藍色,「#名字」(輸入時選的工作項、風險 / 議題)變成可以點的連結——
 * 工作項打開它的卡片、風險 / 議題打開那一筆。用 React 節點畫,不是塞 HTML,內文不可能夾帶標記。
 */
export function RefText({ body, users, refs, boardId, className }: { body: string; users: MentionCandidate[]; refs: BodyRef[]; boardId: string; className?: string }) {
  return (
    <p className={className ?? "whitespace-pre-wrap text-sm text-neutral-800 dark:text-neutral-100"}>
      {splitMentions(body, users).map((segment, i) =>
        segment.kind === "mention" ? (
          <span key={i} className="rounded bg-blue-100 px-1 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            {segment.text}
          </span>
        ) : (
          splitRefs(segment.text, refs).map((part, j) =>
            part.kind === "ref" ? (
              <Link
                key={`${i}-${j}`}
                data-ref-link={part.ref.id}
                href={part.ref.kind === "item" ? `/boards/${boardId}?highlight=${part.ref.id}` : `/boards/${boardId}?view=risks&risk=${part.ref.id}`}
                title={part.ref.kind === "item" ? "打開這個工作項" : "打開這筆風險 / 議題"}
                className={`rounded px-1 font-medium hover:underline ${KIND_CHIP[part.ref.kind]}`}
              >
                {part.text}
              </Link>
            ) : (
              <LinkifiedText key={`${i}-${j}`} text={part.text} />
            )
          )
        )
      )}
    </p>
  );
}
