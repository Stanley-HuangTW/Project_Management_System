/**
 * 匯入 BOM Excel 之後,結果框要說清楚「這份檔案實際帶了什麼」:一個(產品,階段)區塊一行寫幾列,
 * 以及每個產品在這份檔案裡「沒有」哪些階段的區塊(例如整份檔案沒有 POC)——匯入是區塊整個換掉、
 * 沒提到的維持原樣,選到不完整的檔案時不會有任何錯誤,只有這一行看得出少了東西。純函式。
 */

export type ImportedBlock = { product: string; phaseName: string; lines: number };

/** 每個出現在檔案裡的產品,看板上的階段(依看板順序)有哪些在檔案裡沒有它的區塊。全都有就不列。 */
export function missingPhasesByProduct(blocks: { product: string; phaseName: string }[], phaseNames: string[]): string[] {
  const phasesOf = new Map<string, Set<string>>();
  for (const b of blocks) {
    const set = phasesOf.get(b.product) ?? new Set<string>();
    set.add(b.phaseName);
    phasesOf.set(b.product, set);
  }
  const out: string[] = [];
  for (const [product, have] of phasesOf) {
    const missing = phaseNames.filter((name) => !have.has(name));
    if (missing.length > 0) out.push(`${product} 沒有 ${missing.join("、")} 的區塊`);
  }
  return out;
}
