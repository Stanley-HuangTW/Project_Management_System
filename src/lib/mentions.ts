export type MentionCandidate = { id: string; name: string };

export type MentionSegment =
  | { kind: "text"; text: string }
  | { kind: "mention"; text: string; userId: string };

/**
 * Names are matched whole rather than by a `@\w+` pattern: people here are
 * called "Stanley Huang" and "青雲_PM_ALEX", so a word-character rule would
 * catch half a name and miss the rest. Longest first, so "@Alex Chen" is not
 * swallowed by an "@Alex" who also exists.
 */
function byLongestName(candidates: MentionCandidate[]): MentionCandidate[] {
  return [...candidates].sort((a, b) => b.name.length - a.name.length);
}

/** The ids named in a comment body. Each person is returned once, however
 *  many times they are mentioned. */
export function findMentionedUserIds(body: string, candidates: MentionCandidate[]): string[] {
  const found = new Set<string>();
  for (const segment of splitMentions(body, candidates)) {
    if (segment.kind === "mention") found.add(segment.userId);
  }
  return [...found];
}

/**
 * Splits a comment into plain text and mention runs, so the renderer can style
 * the mentions without dangerously setting HTML from user input.
 *
 * Scans left to right and takes the longest name that matches at each "@", so
 * overlapping names cannot produce interleaved segments.
 */
export function splitMentions(body: string, candidates: MentionCandidate[]): MentionSegment[] {
  const ordered = byLongestName(candidates.filter((c) => c.name.trim().length > 0));
  const segments: MentionSegment[] = [];
  let buffer = "";

  for (let i = 0; i < body.length; ) {
    if (body[i] !== "@") {
      buffer += body[i];
      i++;
      continue;
    }
    const match = ordered.find((c) => body.startsWith(c.name, i + 1));
    if (!match) {
      buffer += body[i];
      i++;
      continue;
    }
    if (buffer) {
      segments.push({ kind: "text", text: buffer });
      buffer = "";
    }
    segments.push({ kind: "mention", text: `@${match.name}`, userId: match.id });
    i += 1 + match.name.length;
  }
  if (buffer) segments.push({ kind: "text", text: buffer });
  return segments;
}

/**
 * The partial name being typed after an "@", or null when the caret is not in
 * a mention — what the picker filters on.
 *
 * A name can contain spaces, so the search does not stop at one; it gives up
 * after a newline or a long run, which is the point at which the "@" was
 * almost certainly not the start of a mention at all.
 */
export function activeMentionQuery(body: string, caret: number): { query: string; at: number } | null {
  const upToCaret = body.slice(0, caret);
  const at = upToCaret.lastIndexOf("@");
  if (at < 0) return null;
  const query = upToCaret.slice(at + 1);
  if (query.includes("\n") || query.length > 30) return null;
  // An "@" mid-word (an email address, say) is not the start of a mention.
  const before = at > 0 ? upToCaret[at - 1] : " ";
  if (before.trim() !== "") return null;
  return { query, at };
}

/**
 * 輸入框現在停在哪一個「@」(提到人)或「#」(引用工作項、風險 / 議題)後面:回傳是哪一個符號、已經打的字、
 * 符號的位置;游標不在任何一個符號後面就是 null。兩個符號都有時取離游標最近的那一個。
 * 規則跟 activeMentionQuery 一樣(名稱可以有空格、換行或太長就放棄、字中間的符號不算,例如 email 的 @)。
 */
export function activeTrigger(body: string, caret: number): { trigger: "@" | "#"; query: string; at: number } | null {
  const upToCaret = body.slice(0, caret);
  const at = Math.max(upToCaret.lastIndexOf("@"), upToCaret.lastIndexOf("#"));
  if (at < 0) return null;
  const query = upToCaret.slice(at + 1);
  if (query.includes("\n") || query.length > 30) return null;
  const before = at > 0 ? upToCaret[at - 1] : " ";
  if (before.trim() !== "") return null;
  return { trigger: upToCaret[at] as "@" | "#", query, at };
}

/** 一筆「#」引用:引用的是工作項還是風險 / 議題、它的編號,以及輸入時寫進內文的名字(內文裡是「#名字」)。 */
export type BodyRef = { kind: "item" | "risk"; id: string; label: string };

export type RefSegment = { kind: "text"; text: string } | { kind: "ref"; text: string; ref: BodyRef };

/**
 * 把內文切成一般文字與「#引用」:只認 refs 裡有的、而且內文裡還寫著「#名字」的(使用者後來把字刪掉了就不算)。
 * 名字長的先比,免得「#機構」吃掉「#機構設計」的一半。
 */
export function splitRefs(text: string, refs: BodyRef[]): RefSegment[] {
  const ordered = [...refs].filter((r) => r.label.trim().length > 0).sort((a, b) => b.label.length - a.label.length);
  const segments: RefSegment[] = [];
  let buffer = "";
  for (let i = 0; i < text.length; ) {
    if (text[i] !== "#") {
      buffer += text[i];
      i++;
      continue;
    }
    const match = ordered.find((r) => text.startsWith(r.label, i + 1));
    if (!match) {
      buffer += text[i];
      i++;
      continue;
    }
    if (buffer) {
      segments.push({ kind: "text", text: buffer });
      buffer = "";
    }
    segments.push({ kind: "ref", text: `#${match.label}`, ref: match });
    i += 1 + match.label.length;
  }
  if (buffer) segments.push({ kind: "text", text: buffer });
  return segments;
}
