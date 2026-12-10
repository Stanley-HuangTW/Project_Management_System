"use client";

import { useEffect, useRef } from "react";

/**
 * 分頁裡的清單筆數變了(新增 / 刪除 / 別人的即時更新),就通知項目卡片重讀分頁標題上的數量。
 * 第一次讀進來不通知(標題的數量打開時已經讀過了)。
 */
export function useReportCount(count: number, loading: boolean, onChanged?: () => void) {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (loading) return;
    if (last.current !== null && last.current !== count) onChanged?.();
    last.current = count;
    // onChanged 每次渲染身分可能不同;只在筆數變了才通知。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, loading]);
}
