/**
 * 人員分配的投入百分比:四捨五入成整數,夾在 0–100 之間(最小單位 1%)。
 * 0% 是有意義的:摘要項目的工時是子項目推出來的,負責人 / 指派的人掛在上面只是掛名,不該算工作量。
 */
export function normalizeAllocationPct(pct: number): number {
  return Math.max(0, Math.min(100, Math.round(pct)));
}
