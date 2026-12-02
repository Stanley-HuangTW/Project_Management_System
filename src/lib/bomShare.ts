/**
 * BOM 占比圖要畫的扇形 / 長條:每個零件占整份 BOM 單台成本的百分比(跟表格的「占比(%)」欄同一份數字)。
 * 純函式:列表與占比由呼叫端算好傳進來。
 */
export type ShareSlice = {
  id: string;
  label: string;
  /** 占整份 BOM 的百分比(0–100)。 */
  pct: number;
  /** 對應的台幣金額(單台)。 */
  twd: number;
  /** 「其他」:放不下的小項目合併起來。 */
  other?: boolean;
};

/**
 * 看哪一層:數字 = 第幾層(1 = 最上層,每一列連同它的子項目算一塊);"leaf" = 每個最底層的零件(沒有子項目的列)。
 * 比指定層淺、而且沒有子項目的列也算一塊——不然它的金額會從圖上消失,加起來就不是 100%。
 */
export type ShareLevel = number | "leaf";

export const OTHER_LABEL = "其他";

type ShareLine = { id: string; name: string; depth: number; isAssembly: boolean };

/**
 * 依占比由大到小排,最多 maxSlices 塊;超過的小項目合併成「其他」。占比是 0 的不畫。
 * 最上層的占比加起來是 100%;最底層零件也是(組件本身只是它們的小計)。
 */
export function shareSlices(
  lines: ShareLine[],
  shareById: Map<string, number>,
  totalTwd: number,
  level: ShareLevel,
  maxSlices = 10
): ShareSlice[] {
  const picked = lines
    .filter((l) => (level === "leaf" ? !l.isAssembly : l.depth === level - 1 || (l.depth < level - 1 && !l.isAssembly)))
    .map((l) => {
      const pct = shareById.get(l.id) ?? 0;
      return { id: l.id, label: l.name.trim() || "(未命名)", pct, twd: (pct / 100) * totalTwd };
    })
    .filter((s) => s.pct > 0)
    .sort((a, b) => b.pct - a.pct);
  if (picked.length <= maxSlices) return picked;
  const keep = picked.slice(0, maxSlices - 1);
  const rest = picked.slice(maxSlices - 1);
  return [
    ...keep,
    {
      id: "__other__",
      label: `${OTHER_LABEL}(${rest.length} 項)`,
      pct: rest.reduce((sum, s) => sum + s.pct, 0),
      twd: rest.reduce((sum, s) => sum + s.twd, 0),
      other: true,
    },
  ];
}

/** 這份 BOM 最深有幾層(沒有任何列就是 1)。 */
export function bomDepthCount(lines: { depth: number }[]): number {
  return lines.reduce((m, l) => Math.max(m, l.depth + 1), 1);
}

/**
 * 一打開預設看哪一層:最上層只有一列時(整份 BOM 掛在一個總成底下,圖只會是一整塊),
 * 往下找第一個有兩塊以上的那一層;怎麼找都只有一塊就看最上層。
 */
export function defaultShareLevel(lines: ShareLine[], shareById: Map<string, number>): ShareLevel {
  const depths = bomDepthCount(lines);
  for (let level = 1; level <= depths; level++) {
    if (shareSlices(lines, shareById, 0, level, Infinity).length >= 2) return level;
  }
  return 1;
}

/** 圓餅圖的一塊:從 start 弧度畫到 end 弧度(0 在正上方、順時針),回傳 SVG path。整圓要拆成兩段半圓。 */
export function pieSlicePath(cx: number, cy: number, r: number, start: number, end: number): string {
  const sweep = end - start;
  const pt = (a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  if (sweep >= Math.PI * 2 - 1e-6) {
    return `M ${pt(0)} A ${r} ${r} 0 1 1 ${pt(Math.PI)} A ${r} ${r} 0 1 1 ${pt(0)} Z`;
  }
  const large = sweep > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${pt(start)} A ${r} ${r} 0 ${large} 1 ${pt(end)} Z`;
}
