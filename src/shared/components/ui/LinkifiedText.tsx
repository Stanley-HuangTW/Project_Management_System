"use client";

import { splitUrls } from "@/shared/lib/linkify";

/**
 * 一段文字,裡面的網址(http / https)畫成可以點的連結,新分頁開啟;其餘照原文。
 * 用 React 節點畫,不是塞 HTML,內文不可能夾帶標記。
 */
export function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {splitUrls(text).map((segment, i) =>
        segment.kind === "url" ? (
          <a
            key={i}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            data-linkified-url
            onClick={(e) => e.stopPropagation()}
            className="break-all text-blue-600 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
          >
            {segment.text}
          </a>
        ) : (
          <span key={i}>{segment.text}</span>
        )
      )}
    </>
  );
}
