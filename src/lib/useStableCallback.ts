import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * 每次渲染都拿到同一個函式(身分不變),呼叫時執行的是最新那一次渲染的內容。
 * 給 React.memo 的子元件用:函式 props 每次都是新的就永遠比不出「沒變」,整張大表每次都重畫。
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
