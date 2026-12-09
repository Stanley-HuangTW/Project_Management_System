/**
 * 內文裡的網址:找出 http(s):// 開頭的一段,讓畫面畫成可以點的連結。純邏輯。
 *
 * - 只認 http / https(javascript:、data: 這類一律不算連結)。
 * - 網址只由半形可見字元組成,遇到空白或中文 / 全形標點(「:」「,」「。」「)」…)就停,
 *   所以「線材規劃:https://…」冒號前的中文不會被吃進去、網址後面接中文也不會。
 * - 結尾的半形標點(. , ; : ! ? ' ")、沒有成對的 ) ] } 不算網址的一部分。
 */

export type UrlSegment = { kind: "text"; text: string } | { kind: "url"; text: string; href: string };

const URL_PATTERN = /https?:\/\/[\x21-\x7E]+/gi;

const TRAILING = /[.,;:!?'"]$/;
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/** 去掉結尾不該算網址的字元,回傳剩下的網址。 */
function trimTrailing(raw: string): string {
  let url = raw;
  for (;;) {
    if (TRAILING.test(url)) {
      url = url.slice(0, -1);
      continue;
    }
    const last = url[url.length - 1];
    const open = PAIRS[last];
    if (open && url.split(last).length - 1 > url.split(open).length - 1) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** 一段文字切成「一般文字」與「網址」,依原本的順序;沒有網址就是原文一段。 */
export function splitUrls(text: string): UrlSegment[] {
  const segments: UrlSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const url = trimTrailing(match[0]);
    // 只有 "http://" 這種沒有主機名稱的不算。
    if (!/^https?:\/\/[^\s/?#]+/i.test(url)) continue;
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) });
    segments.push({ kind: "url", text: url, href: url });
    cursor = start + url.length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments;
}
