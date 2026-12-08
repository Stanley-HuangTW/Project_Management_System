import type { Discipline } from "@/lib/labourPlan";
import type { OrgUnit } from "@/shared/lib/orgUnits";

/**
 * 人力堆疊表。
 *
 * LabourPlan(階段 × 單位人月)是結果,這裡是推算過程:一列是一個人力名額,
 * 每個月填 FTE,加總才得到人月。人力不是一次投入的 —— EE 在 EFS 就要全開,
 * QA 要等到有東西可測才進來,PM 從頭跟到尾但不是全職。只有逐月填,這些才
 *表達得出來。
 *
 * 月份軸來自預算階段的起訖日,不是看板的排程。預算表是初期評估,跟實際
 * 時程一定有落差 —— 那個落差是要拿來比的,不是要抹平的。
 */

export type MonthKey = string; // "YYYY-MM"

export type PhaseRow = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  /** 對上的看板階段列;沒對上就不比較時程。 */
  itemId: string | null;
};

export type SlotRow = {
  id: string;
  discipline: Discipline;
  label: string;
  func: string;
  /** 指到的人;null = 還沒指定,那一列顯示 ownerName 裡的 TBH。 */
  userId: string | null;
  ownerName: string;
  description: string;
  /** 月份 → FTE。沒填的月份不會出現。 */
  months: Record<MonthKey, number>;
};

/** "2026-03" 這種鍵,從 "2026-03-16" 這種日期取出來。 */
export function monthKeyOf(isoDate: string): MonthKey {
  return isoDate.slice(0, 7);
}

function addMonth(key: MonthKey): MonthKey {
  const [year, month] = key.split("-").map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

/**
 * 表格的月份欄位:從最早的階段開始月,到最晚的階段結束月,中間一個都不跳。
 * 中間有空檔的月份仍然要留欄位,否則三月接六月會看起來像連續的。
 */
export function monthAxis(phases: { startDate: string; endDate: string }[]): MonthKey[] {
  if (phases.length === 0) return [];
  const starts = phases.map((p) => monthKeyOf(p.startDate));
  const ends = phases.map((p) => monthKeyOf(p.endDate));
  let cursor = starts.reduce((a, b) => (a < b ? a : b));
  const last = ends.reduce((a, b) => (a > b ? a : b));

  const axis: MonthKey[] = [];
  // 上限純粹是防呆:資料壞掉(結束日早於開始日幾十年)時不要無限跑。
  for (let i = 0; cursor <= last && i < 600; i++) {
    axis.push(cursor);
    cursor = addMonth(cursor);
  }
  return axis;
}

/** 哪個階段涵蓋這個月。重疊時取先排到的那個(只用來標示「這個月算哪個階段」;人月的分攤看 phaseSharesOfMonth)。 */
export function phaseOfMonth(phases: PhaseRow[], month: MonthKey): PhaseRow | null {
  return (
    phases.find((p) => monthKeyOf(p.startDate) <= month && month <= monthKeyOf(p.endDate)) ?? null
  );
}

/** 階段在這個月內佔幾天(階段起訖日跟這個月的交集)。 */
function daysInMonth(phase: PhaseRow, month: MonthKey): number {
  const [year, mon] = month.split("-").map(Number);
  const monthStart = Date.UTC(year, mon - 1, 1);
  const monthEnd = Date.UTC(year, mon, 0);
  const from = Math.max(monthStart, Date.parse(phase.startDate.slice(0, 10)));
  const to = Math.min(monthEnd, Date.parse(phase.endDate.slice(0, 10)));
  return to < from ? 0 : Math.round((to - from) / 86_400_000) + 1;
}

/**
 * 這個月的人月怎麼分給階段:只有一個階段涵蓋就整個月給它;幾個階段在這個月重疊,
 * 就照各階段在這個月內各佔幾天的比例分(加起來是 1,人月不會多也不會少)。
 * 沒有階段涵蓋 → 空陣列。
 */
export function phaseSharesOfMonth(phases: PhaseRow[], month: MonthKey): { phase: PhaseRow; share: number }[] {
  const covering = phases.filter((p) => monthKeyOf(p.startDate) <= month && month <= monthKeyOf(p.endDate));
  if (covering.length <= 1) return covering.map((phase) => ({ phase, share: 1 }));
  const days = covering.map((p) => daysInMonth(p, month));
  const total = days.reduce((t, d) => t + d, 0);
  // 日期壞掉(起訖顛倒)算不出天數時,退回「歸給先排到的那個」。
  if (total <= 0) return [{ phase: covering[0], share: 1 }];
  return covering.map((phase, i) => ({ phase, share: days[i] / total })).filter((s) => s.share > 0);
}

export type SlotTotal = {
  slotId: string;
  personMonths: number;
  amount: number;
  /** true = 這個名額用指到的那個人的個人月薪算,不是單位標準月薪。 */
  personal: boolean;
};

/**
 * 有指到人、而且那個人設了個人月薪(> 0)的名額 → 用他的月薪算人力預算;其他的名額(還沒指人、
 * 或那個人沒設月薪)維持用單位標準月薪。回傳 名額 id → 月薪,只有前一種會出現。
 *
 * 只看月薪、不看時薪:規劃是「幾個人月 × 一個月多少錢」,月薪就是那個月的錢;時薪是算實際工時成本用的
 * (見 labourPlan.ts 的 effectiveHourlyRate),兩邊本來就分開。
 */
export function slotRatesFromSalaries(
  slots: { id: string; userId: string | null }[],
  salaryByUser: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const slot of slots) {
    const salary = slot.userId ? (salaryByUser[slot.userId] ?? 0) : 0;
    if (salary > 0) out[slot.id] = salary;
  }
  return out;
}

export type DisciplineTotal = {
  discipline: Discipline;
  personMonths: number;
  amount: number;
  /** 這個單位每個月加起來要幾個人 —— 過不過載看這一列。 */
  byMonth: Record<MonthKey, number>;
};

export type PhaseTotal = {
  phaseId: string;
  phaseName: string;
  personMonths: number;
  amount: number;
  /** 這個階段裡各單位分別多少人月,就是 LabourPlan 那張表的內容。 */
  byDiscipline: { discipline: Discipline; personMonths: number; amount: number }[];
};

export type LabourSheet = {
  months: MonthKey[];
  slotTotals: SlotTotal[];
  byDiscipline: DisciplineTotal[];
  byPhase: PhaseTotal[];
  /** 每個月全部單位加起來幾個人。 */
  headcountByMonth: Record<MonthKey, number>;
  totalPersonMonths: number;
  totalAmount: number;
  /** 有排人月、但單位沒有標準月薪,所以算不出錢的。 */
  unpricedDisciplines: Discipline[];
  /** 有填 FTE 但落在所有階段之外的月份 —— 那些人月進不了任何階段預算。 */
  monthsOutsideAnyPhase: MonthKey[];
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildLabourSheet(
  phases: PhaseRow[],
  slots: SlotRow[],
  disciplineRates: Partial<Record<Discipline, number>>,
  units: OrgUnit[],
  /** 名額 id → 個人月薪(見 slotRatesFromSalaries);有的名額用它、其他的用單位標準月薪。 */
  slotRates: Record<string, number> = {}
): LabourSheet {
  const DISCIPLINES = units.map((u) => u.code);
  const months = monthAxis(phases);
  const unpriced = new Set<Discipline>();
  const orphanMonths = new Set<MonthKey>();

  /** 這個名額一個月多少錢:個人月薪優先,沒有就是單位標準月薪,再沒有就是 0(算不出錢)。 */
  const rateOfSlot = (slot: SlotRow): number => slotRates[slot.id] ?? disciplineRates[slot.discipline] ?? 0;
  const cost = (personMonths: number, rate: number): number => (personMonths > 0 && rate > 0 ? personMonths * rate : 0);

  const slotTotals: SlotTotal[] = slots.map((slot) => {
    const personMonths = Object.values(slot.months).reduce((t, fte) => t + fte, 0);
    const rate = rateOfSlot(slot);
    if (personMonths > 0 && rate <= 0) unpriced.add(slot.discipline);
    return {
      slotId: slot.id,
      personMonths: round2(personMonths),
      amount: Math.round(cost(personMonths, rate)),
      personal: slot.id in slotRates,
    };
  });

  const headcountByMonth: Record<MonthKey, number> = {};
  const byDiscipline: DisciplineTotal[] = DISCIPLINES.map((discipline) => {
    const mine = slots.filter((s) => s.discipline === discipline);
    const byMonth: Record<MonthKey, number> = {};
    let personMonths = 0;
    let amount = 0;
    for (const slot of mine) {
      const rate = rateOfSlot(slot);
      for (const [month, fte] of Object.entries(slot.months)) {
        if (fte <= 0) continue;
        byMonth[month] = round2((byMonth[month] ?? 0) + fte);
        headcountByMonth[month] = round2((headcountByMonth[month] ?? 0) + fte);
        personMonths += fte;
        amount += cost(fte, rate);
        if (!phaseOfMonth(phases, month)) orphanMonths.add(month);
      }
    }
    return {
      discipline,
      personMonths: round2(personMonths),
      amount: Math.round(amount),
      byMonth,
    };
  });

  // 每個月歸到涵蓋它的階段(重疊的照天數比例分),於是「階段 × 單位人月」是算出來的,不是另外填的。
  const sharesByMonth = new Map<MonthKey, { phase: PhaseRow; share: number }[]>();
  const shareOf = (month: MonthKey, phaseId: string): number => {
    let shares = sharesByMonth.get(month);
    if (!shares) {
      shares = phaseSharesOfMonth(phases, month);
      sharesByMonth.set(month, shares);
    }
    return shares.find((s) => s.phase.id === phaseId)?.share ?? 0;
  };
  const byPhase: PhaseTotal[] = phases.map((phase) => {
    const perDiscipline = DISCIPLINES.map((discipline) => {
      let personMonths = 0;
      let amount = 0;
      for (const slot of slots.filter((s) => s.discipline === discipline)) {
        const rate = rateOfSlot(slot);
        for (const [month, fte] of Object.entries(slot.months)) {
          // 重疊的月份照各階段在那個月內的天數比例分,加起來還是一個月的人月。
          if (fte <= 0) continue;
          const share = shareOf(month, phase.id);
          if (share <= 0) continue;
          personMonths += fte * share;
          amount += cost(fte, rate) * share;
        }
      }
      return {
        discipline,
        personMonths: round2(personMonths),
        amount: Math.round(amount),
      };
    });
    return {
      phaseId: phase.id,
      phaseName: phase.name,
      personMonths: round2(perDiscipline.reduce((t, d) => t + d.personMonths, 0)),
      amount: perDiscipline.reduce((t, d) => t + d.amount, 0),
      byDiscipline: perDiscipline,
    };
  });

  return {
    months,
    slotTotals,
    byDiscipline,
    byPhase,
    headcountByMonth,
    totalPersonMonths: round2(byDiscipline.reduce((t, d) => t + d.personMonths, 0)),
    totalAmount: byDiscipline.reduce((t, d) => t + d.amount, 0),
    unpricedDisciplines: DISCIPLINES.filter((d) => unpriced.has(d)),
    monthsOutsideAnyPhase: [...orphanMonths].sort(),
  };
}

const DAY_MS = 86_400_000;

function daysBetween(startIso: string, endIso: string): number {
  return Math.round((Date.parse(endIso) - Date.parse(startIso)) / DAY_MS) + 1;
}

export type PhaseVariance = {
  phaseId: string;
  phaseName: string;
  plannedStart: string;
  plannedEnd: string;
  plannedDays: number;
  /** 看板上那一列現在算出來的日期。沒對上看板階段時是 null。 */
  actualStart: string | null;
  actualEnd: string | null;
  actualDays: number | null;
  /** 現在比當初多幾天。負數 = 比當初短。 */
  daysVariance: number | null;
  /** 當初編的人力預算(元)。 */
  plannedAmount: number;
  /**
   * 照現在的工期,同樣的人力配置要花多少 —— 工期拉長 N%,人月就多 N%。
   * 這是「人數不變、時間拉長」這個假設下的推算,不是重排一次人力。
   */
  projectedAmount: number | null;
  amountVariance: number | null;
};

/**
 * 當初排的 vs 現在要的。
 *
 * 預算表的階段日期跟看板時程是分開的兩組數字,這支把它們對起來看。金額那
 * 一欄按工期等比例推算:工期多 20%,同一批人就要多待 20%,人力成本跟著多
 * 20%。真要重排人力當然不會這麼平均,但在「延誤了大概要多少錢」這個問題
 * 上,它給的是對的量級,而且假設講得出來。
 */
export function phaseVariances(
  phases: PhaseRow[],
  byPhase: PhaseTotal[],
  /** 看板上那幾列階段現在算出來的起訖日,itemId → { start, end }。 */
  actualRanges: Map<string, { start: string; end: string }>
): PhaseVariance[] {
  const amountOf = new Map(byPhase.map((p) => [p.phaseId, p.amount]));

  return phases.map((phase) => {
    const plannedDays = daysBetween(phase.startDate, phase.endDate);
    const plannedAmount = amountOf.get(phase.id) ?? 0;
    const actual = phase.itemId ? actualRanges.get(phase.itemId) : undefined;

    if (!actual) {
      return {
        phaseId: phase.id,
        phaseName: phase.name,
        plannedStart: phase.startDate,
        plannedEnd: phase.endDate,
        plannedDays,
        actualStart: null,
        actualEnd: null,
        actualDays: null,
        daysVariance: null,
        plannedAmount,
        projectedAmount: null,
        amountVariance: null,
      };
    }

    const actualDays = daysBetween(actual.start, actual.end);
    const projectedAmount =
      plannedDays > 0 ? Math.round((plannedAmount * actualDays) / plannedDays) : plannedAmount;

    return {
      phaseId: phase.id,
      phaseName: phase.name,
      plannedStart: phase.startDate,
      plannedEnd: phase.endDate,
      plannedDays,
      actualStart: actual.start,
      actualEnd: actual.end,
      actualDays,
      daysVariance: actualDays - plannedDays,
      plannedAmount,
      projectedAmount,
      amountVariance: projectedAmount - plannedAmount,
    };
  });
}

/** 時間軸的刻度。人月的格子永遠是月,這只影響上面那幾條帶畫多細。 */
export type AxisUnit = "month" | "week";

export type Band = { id: string; name: string; startDate: string; endDate: string; color: string };

/**
 * 把帶排進列裡:會疊在一起的往下放一列。
 *
 * 判斷的是「在軸上佔到哪幾欄」而不是日期有沒有交集 —— 月刻度下,5/15 結束
 * 與 5/20 開始的兩段日期並不重疊,卻都落在 2026-05 那一欄,畫出來就是疊在
 * 一起。貪心法由左往右放,放得下就同一列,所以不會無謂地多佔高度。
 */
export function packBandRows(bands: Band[], axis: string[], unit: AxisUnit): Band[][] {
  const sorted = [...bands].sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate)
  );
  const rows: { band: Band; from: number; to: number }[][] = [];
  for (const band of sorted) {
    const span = axisSpan(axis, unit, band.startDate, band.endDate);
    // 落在軸外的畫不出來,也就不佔位。
    if (!span) continue;
    const row = rows.find((r) => r.every((b) => b.to < span.from || b.from > span.to));
    if (row) row.push({ band, ...span });
    else rows.push([{ band, ...span }]);
  }
  return rows.map((r) => r.map((entry) => entry.band));
}

/** 一週的開始(週一),用 ISO 日期算,不碰時區。 */
function weekStart(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day);
  return date.toISOString().slice(0, 10);
}

/**
 * 時間軸的欄位。月刻度就是 monthAxis;週刻度是每週一一欄。
 *
 * 週刻度下人月的格子仍然是一格一個月,只是橫跨那個月的幾週 —— FTE 的資料
 * 模型本來就是月,拆成週會變成憑空捏造的精度。
 */
export function buildAxis(phases: { startDate: string; endDate: string }[], unit: AxisUnit): string[] {
  if (unit === "month") return monthAxis(phases);
  if (phases.length === 0) return [];

  const from = weekStart(phases.reduce((min, p) => (p.startDate < min ? p.startDate : min), phases[0].startDate));
  const last = weekStart(phases.reduce((max, p) => (p.endDate > max ? p.endDate : max), phases[0].endDate));

  const axis: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  // 上限純粹是防呆:資料壞掉時不要無限跑。
  for (let i = 0; i < 600; i++) {
    const iso = cursor.toISOString().slice(0, 10);
    axis.push(iso);
    if (iso >= last) break;
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return axis;
}

/** 一段期間在軸上佔哪幾欄。落在軸外就回 null。 */
export function axisSpan(
  axis: string[],
  unit: AxisUnit,
  startDate: string,
  endDate: string
): { from: number; to: number } | null {
  if (axis.length === 0) return null;
  const key = (iso: string) => (unit === "month" ? monthKeyOf(iso) : weekStart(iso));
  const startKey = key(startDate);
  const endKey = key(endDate);

  // 找不到精確的一欄時退到範圍內最近的 —— 期間可能從軸的左邊之外開始。
  let from = axis.indexOf(startKey);
  if (from === -1) from = startKey < axis[0] ? 0 : -1;
  let to = axis.indexOf(endKey);
  if (to === -1) to = endKey > axis[axis.length - 1] ? axis.length - 1 : -1;
  if (from === -1 || to === -1 || to < from) return null;
  return { from, to };
}

/**
 * 每個月在軸上佔哪幾欄。
 *
 * 週刻度下,跨月的那一週(例如 3/30 到 4/5)整欄算給它開始日所在的月份 ——
 * 兩個月各算一次的話,月份的格子會互相疊到,而且加起來比軸還寬。這樣切
 * 每一欄恰好屬於一個月,月份的格子就能精準鋪滿整條軸。
 */
export function monthColumnSpans(
  axis: string[],
  unit: AxisUnit,
  months: MonthKey[]
): { month: MonthKey; from: number; to: number }[] {
  if (unit === "month") {
    return months
      .map((month) => ({ month, from: axis.indexOf(month), to: axis.indexOf(month) }))
      .filter((s) => s.from !== -1);
  }
  const spans = new Map<MonthKey, { month: MonthKey; from: number; to: number }>();
  axis.forEach((weekStartIso, index) => {
    const month = monthKeyOf(weekStartIso);
    const existing = spans.get(month);
    if (existing) existing.to = index;
    else spans.set(month, { month, from: index, to: index });
  });
  return months.map((month) => spans.get(month)).filter((s): s is NonNullable<typeof s> => !!s);
}

/**
 * ISO 週數。給週刻度的表頭用 —— 一整排日期讀不出「這是第幾週」,而排程
 * 上大家講的是週次。
 */
export function isoWeekNumber(iso: string): number {
  const date = new Date(`${iso}T00:00:00Z`);
  // 移到當週的星期四:ISO 規定含當年第一個星期四的那一週是第 1 週。
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(
    firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7)
  );
  return Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000)) + 1;
}

/**
 * 一個名額一個月最多投入 1。
 *
 * 一個名額代表一個人,不是一個團隊 —— 讓它超過 1 的話,「每月總人數」那一
 * 列會算出比實際頭數還多的人,而那一列正是拿來判斷過不過載的。要兩個人做
 * 同一件事,就開兩個名額。
 */
export const MAX_FTE = 1;

export const FTE_CAP_MESSAGE = "一個名額一個月最多 1(全職)。需要兩個人請開兩個名額。";
