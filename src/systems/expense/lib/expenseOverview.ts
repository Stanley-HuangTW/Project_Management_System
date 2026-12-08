/**
 * 費用申請系統管理者看的「各專案目前花多少錢、還有多少預算」。純函式。
 *
 * 範圍只算「費用」類別(差旅、材料、治具/模具、委外、認證、其他),不含人力:人力成本是核准過的工時 × 時薪自動算的,
 * 不是費用申請的對象。數字跟專案管理系統預算頁同一份帳(核准預算、已承諾、實際支出),所以兩邊對得起來。
 * 剩餘 = 核准預算 − 已承諾 − 已花。「簽核中」是還沒核准的申請,還沒算進預算,另外列出來看。
 */
export type OverviewInput = {
  boards: { id: string; name: string }[];
  budgets: { boardId: string; amount: number }[];
  commitments: { boardId: string; amount: number }[];
  expenses: { boardId: string; amount: number }[];
  requests: { boardId: string; status: string; amount: number }[];
};

export type ProjectOverviewRow = {
  boardId: string;
  boardName: string;
  /** 核准預算(費用類別合計)。 */
  budget: number;
  /** 已承諾:核准了、還沒核銷的申請(加上預算頁自己記的已下單未入帳)。 */
  committed: number;
  /** 實際支出(核銷的與預算頁自己記的)。 */
  spent: number;
  /** 核准預算 − 已承諾 − 已花;負的就是超支。 */
  remaining: number;
  /** (已承諾 + 已花)÷ 預算;沒編預算是 null。 */
  usedPct: number | null;
  /** 還在簽核中的申請:件數與金額(還沒算進預算)。 */
  pendingCount: number;
  pendingAmount: number;
  isOver: boolean;
  noBudget: boolean;
};

export function buildProjectOverview(input: OverviewInput): ProjectOverviewRow[] {
  const sumBy = (rows: { boardId: string; amount: number }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.boardId, (m.get(r.boardId) ?? 0) + r.amount);
    return m;
  };
  const budget = sumBy(input.budgets);
  const committed = sumBy(input.commitments);
  const spent = sumBy(input.expenses);
  const pending = new Map<string, { count: number; amount: number }>();
  for (const r of input.requests) {
    if (r.status !== "PENDING") continue;
    const p = pending.get(r.boardId) ?? { count: 0, amount: 0 };
    p.count += 1;
    p.amount += r.amount;
    pending.set(r.boardId, p);
  }

  const rows: ProjectOverviewRow[] = [];
  for (const b of input.boards) {
    const bud = budget.get(b.id) ?? 0;
    const com = committed.get(b.id) ?? 0;
    const sp = spent.get(b.id) ?? 0;
    const pe = pending.get(b.id) ?? { count: 0, amount: 0 };
    // 完全沒有預算、也沒有任何費用往來的專案不列,免得一長串零。
    if (bud === 0 && com === 0 && sp === 0 && pe.count === 0) continue;
    const remaining = bud - com - sp;
    rows.push({
      boardId: b.id,
      boardName: b.name,
      budget: bud,
      committed: com,
      spent: sp,
      remaining,
      usedPct: bud > 0 ? Math.round(((com + sp) / bud) * 100) : null,
      pendingCount: pe.count,
      pendingAmount: pe.amount,
      isOver: bud > 0 ? remaining < 0 : com + sp > 0,
      noBudget: bud === 0,
    });
  }
  // 最緊的排前面:超支的、用得最多的;沒編預算的接在後面。
  return rows.sort((a, b) => {
    if (a.noBudget !== b.noBudget) return a.noBudget ? 1 : -1;
    return (b.usedPct ?? 0) - (a.usedPct ?? 0) || a.boardName.localeCompare(b.boardName, "zh-Hant");
  });
}
