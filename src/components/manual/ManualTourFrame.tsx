"use client";

import { useRef } from "react";

/**
 * 使用導覽動畫的框:同網域的 iframe,載入後依裡面內容的高度調整自己,不出現雙層捲軸。
 * 動畫頁在 ?embed=1 時會拿掉自己的標題、並跟著平台的深淺色。
 */
export function ManualTourFrame({ kind = "pm" }: { kind?: "pm" | "issues" }) {
  const ref = useRef<HTMLIFrameElement>(null);

  function fit() {
    const doc = ref.current?.contentDocument;
    if (!doc || !ref.current) return;
    ref.current.style.height = `${Math.ceil(doc.body.getBoundingClientRect().height)}px`;
  }

  function onLoad() {
    fit();
    const doc = ref.current?.contentDocument;
    if (!doc) return;
    // 視窗大小改變時,動畫舞台跟著縮放,高度也要跟著變。
    new ResizeObserver(fit).observe(doc.body);
  }

  return (
    <iframe
      ref={ref}
      title={kind === "issues" ? "ISSUE TRACKER 使用導覽動畫" : "工作管理平台使用導覽動畫"}
      src={kind === "issues" ? "/api/manual/tour?embed=1&kind=issues" : "/api/manual/tour?embed=1"}
      onLoad={onLoad}
      data-manual-tour-frame
      className="block h-[900px] w-full rounded-lg border border-neutral-200 dark:border-neutral-700"
    />
  );
}
