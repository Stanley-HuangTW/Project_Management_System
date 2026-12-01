/**
 * 樣機 BOM 表的欄位篩選(條件篩選)。純函式,不碰畫面與資料庫。
 *
 * 每個欄位依型別有一種條件:文字(包含 / 只看空白)、數字(最小~最大)、日期(從~到)、
 * 挑選值(下拉選單、人員、幣別)、有 / 沒有(勾選、檔案附件)。不同欄位的條件同時成立(且)。
 * BOM 是一棵樹:符合的列要連同它所有的上層一起顯示,才看得出它掛在哪個子集底下(跟工作項的篩選一樣)。
 */

export type ColumnFilter =
  | { kind: "text"; text: string; blank: boolean }
  | { kind: "range"; min: number | null; max: number | null }
  | { kind: "date"; from: string | null; to: string | null }
  | { kind: "values"; values: string[] }
  | { kind: "has"; has: boolean };

export type FilterKind = ColumnFilter["kind"];

/** 這個條件有沒有真的限制什麼(空的條件不算,等於沒篩)。 */
export function isFilterActive(f: ColumnFilter | undefined): boolean {
  if (!f) return false;
  switch (f.kind) {
    case "text":
      return f.blank || f.text.trim() !== "";
    case "range":
      return f.min !== null || f.max !== null;
    case "date":
      return !!f.from || !!f.to;
    case "values":
      return f.values.length > 0;
    case "has":
      return true;
  }
}

/** 這個條件的白話說明(欄位標題旁的提示、清除列的說明用)。 */
export function describeFilter(f: ColumnFilter, valueLabel: (v: string) => string = (v) => v): string {
  switch (f.kind) {
    case "text":
      return f.blank ? "空白" : `包含「${f.text.trim()}」`;
    case "range":
      return f.min !== null && f.max !== null ? `${f.min} ~ ${f.max}` : f.min !== null ? `≥ ${f.min}` : `≤ ${f.max}`;
    case "date":
      return f.from && f.to ? `${f.from} ~ ${f.to}` : f.from ? `${f.from} 以後` : `${f.to} 以前`;
    case "values":
      return f.values.map((v) => (v === "" ? "(空白)" : valueLabel(v))).join("、");
    case "has":
      return f.has ? "有" : "沒有";
  }
}

function asNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const textOf = (raw: unknown): string => (raw === null || raw === undefined ? "" : String(raw).trim());

/** 一格的值符不符合這個條件。沒有條件(或空條件)一律符合。 */
export function matchesFilter(raw: unknown, f: ColumnFilter | undefined): boolean {
  if (!f || !isFilterActive(f)) return true;
  switch (f.kind) {
    case "text": {
      const s = textOf(raw);
      if (f.blank) return s === "";
      const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
      const hay = s.toLowerCase();
      return words.every((w) => hay.includes(w));
    }
    case "range": {
      const n = asNumber(raw);
      if (n === null) return false;
      return (f.min === null || n >= f.min) && (f.max === null || n <= f.max);
    }
    case "date": {
      const s = textOf(raw).slice(0, 10);
      if (!s) return false;
      return (!f.from || s >= f.from) && (!f.to || s <= f.to);
    }
    case "values":
      return f.values.includes(textOf(raw));
    case "has":
      return f.has ? raw === true : raw !== true;
  }
}

/**
 * 哪些列要顯示:自己符合所有條件的列,加上它們所有的上層。沒有任何有效條件回 null(全部顯示)。
 * nodes 是整份 BOM 攤平的清單(要有 id 與 parentId);valueOf 取某一列在某個欄位(key)的值。
 */
export function visibleLineIds(
  nodes: { id: string; parentId: string | null }[],
  filters: Record<string, ColumnFilter>,
  valueOf: (id: string, key: string) => unknown
): Set<string> | null {
  const active = Object.entries(filters).filter(([, f]) => isFilterActive(f));
  if (active.length === 0) return null;
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  const visible = new Set<string>();
  for (const node of nodes) {
    if (!active.every(([key, f]) => matchesFilter(valueOf(node.id, key), f))) continue;
    let cur: string | null = node.id;
    // 往上把上層都加進來(碰到已經加過的就停,上層的上層一定也加過了;繞成圈的資料也不會無限跑)。
    for (let hops = 0; cur && !visible.has(cur) && hops < 1000; hops++) {
      visible.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
  }
  return visible;
}

// ---------- 排序 ----------

export type SortDir = "asc" | "desc";

const isEmptyValue = (raw: unknown): boolean => raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "") || raw === false;

/**
 * 兩格的值怎麼排。空白(沒填、false、沒有檔案)不管升冪降冪都排在最後——降冪不該把一堆空白頂到最上面;
 * 兩邊都是數字(或數字字串)就比大小,不然照字比(中文、數字照自然順序:零件 2 排在零件 10 前面)。
 */
export function compareForSort(a: unknown, b: unknown, dir: SortDir): number {
  const emptyA = isEmptyValue(a);
  const emptyB = isEmptyValue(b);
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  const na = asNumber(a);
  const nb = asNumber(b);
  const cmp =
    na !== null && nb !== null
      ? na - nb
      : String(a).trim().localeCompare(String(b).trim(), "zh-Hant", { numeric: true, sensitivity: "base" });
  return dir === "asc" ? cmp : -cmp;
}

/** 穩定排序(值一樣的維持原本的順序)。不改原陣列。 */
export function sortedBy<T>(items: T[], valueOf: (item: T) => unknown, dir: SortDir): T[] {
  return items
    .map((item, index) => ({ item, index, value: valueOf(item) }))
    .sort((x, y) => compareForSort(x.value, y.value, dir) || x.index - y.index)
    .map((x) => x.item);
}
