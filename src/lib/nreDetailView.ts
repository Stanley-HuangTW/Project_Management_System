/**
 * 整個專案 NRE 的「各類型明細」表:搜尋與排序(純邏輯)。
 *
 * 搜尋:打幾個字就篩幾個字,空白隔開的每個詞都要出現在這一筆的文字欄位(範圍、細項 / 委託項目、廠商 / 委託單位、
 * 時間範圍、估算基礎、備註)裡,不分大小寫。排序:點欄名由小到大 → 由大到小 → 取消;空的「—」不管怎麼排都放最後面。
 */
export type NreDetailKey = "phase" | "subItem" | "subject" | "description" | "vendor" | "range" | "basis" | "quantity" | "unitPrice" | "amount" | "applied" | "note";
export type NreDetailSort = { key: NreDetailKey; dir: "asc" | "desc" } | null;

export type NreDetailLine = {
  phaseId: string | null;
  description: string;
  vendor: string | null;
  startDate: string | null;
  endDate: string | null;
  basis: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  appliedAmount: number | null;
  note: string | null;
  /** 子項(費用內容說明)的名字與會計科目;沒有就是 null / 沒給。 */
  subItemName?: string | null;
  subject?: string | null;
};

type PhaseLabel = { name: string; start?: string };

const TEXT_KEYS: NreDetailKey[] = ["phase", "subItem", "subject", "description", "vendor", "range", "basis", "note"];

function valueOf(line: NreDetailLine, key: NreDetailKey, phase: PhaseLabel): string | number | null {
  const text = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  switch (key) {
    case "phase":
      // 階段照人力表上的起始日先後排(沒有起始日的放後面,同日再比名稱),不是照字母。
      return phase.start ? `${phase.start} ${phase.name}` : phase.name ? `9999-99-99 ${phase.name}` : null;
    case "subItem":
      return text(line.subItemName);
    case "subject":
      return text(line.subject);
    case "description":
      return text(line.description);
    case "vendor":
      return text(line.vendor);
    case "range":
      return line.startDate && line.endDate ? `${line.startDate} ${line.endDate}` : null;
    case "basis":
      return text(line.basis);
    case "note":
      return text(line.note);
    case "quantity":
      return line.quantity;
    case "unitPrice":
      return line.unitPrice;
    case "amount":
      return line.amount;
    case "applied":
      return line.appliedAmount;
  }
}

/** 搜尋用的文字:各文字欄位接起來。階段用名稱(不是排序用的起始日)。 */
function searchText(line: NreDetailLine, phase: PhaseLabel): string {
  return TEXT_KEYS.map((key) => (key === "phase" ? phase.name : (valueOf(line, key, phase) ?? "")))
    .join("\n")
    .toLowerCase();
}

export function viewNreDetail<T extends NreDetailLine>(
  lines: T[],
  options: { query: string; sort: NreDetailSort },
  phaseOf: (phaseId: string | null) => PhaseLabel
): T[] {
  const terms = options.query.toLowerCase().split(/\s+/).filter(Boolean);
  const kept = terms.length === 0 ? lines : lines.filter((l) => {
    const haystack = searchText(l, phaseOf(l.phaseId));
    return terms.every((t) => haystack.includes(t));
  });
  const sort = options.sort;
  if (!sort) return kept;
  return [...kept].sort((x, y) => {
    const a = valueOf(x, sort.key, phaseOf(x.phaseId));
    const b = valueOf(y, sort.key, phaseOf(y.phaseId));
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    const c =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), "zh-Hant", { numeric: true, sensitivity: "base" });
    return sort.dir === "asc" ? c : -c;
  });
}

/** 點欄名:由小到大 → 由大到小 → 取消排序。 */
export function nextNreDetailSort(current: NreDetailSort, key: NreDetailKey): NreDetailSort {
  if (!current || current.key !== key) return { key, dir: "asc" };
  return current.dir === "asc" ? { key, dir: "desc" } : null;
}
