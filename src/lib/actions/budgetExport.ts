"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { COST_CATEGORIES } from "@/lib/budget";
import { getBudgetView } from "@/lib/actions/budget";
import { getNreProject, getNreSheet, type NreLineRow } from "@/lib/actions/nre";
import { getLabourSheetView } from "@/lib/actions/labourSheet";
import { getProtoPlanView } from "@/lib/actions/protoPlan";
import { getBomContext, getBomView } from "@/lib/actions/bom";
import { getLabourPlanView } from "@/lib/actions/labourPlan";
import { buildBudgetWorkbook, type SheetSpec } from "@/lib/export/budgetWorkbook";
import { protoPlanSheet, protoTimelineSheet, type ProtoTimelineMachine } from "@/lib/export/protoExportSheets";
import { getItemDateRange } from "@/lib/gantt";
import { listHolidays, toHolidaySet } from "@/shared/lib/holidays";
import {
  BUDGET_EXPORT_PARTS,
  PART_TITLES,
  bomSheet,
  budgetSheet,
  labourPlanSheet,
  labourMatrixSheet,
  labourPhaseSheet,
  nreSheet,
  type BomExportInput,
  type BudgetExportPart,
  type BudgetRowInput,
} from "@/lib/export/budgetExportSheets";

/**
 * 預算頁的「匯出 Excel」:依選的範圍(整個專案 / 某個階段)與要的分頁,把預算相關的表放進同一個活頁簿。
 * 每一張表都用那個分頁自己的載入函式,所以權限(看得到預算金額、DM 的可見範圍…)跟畫面完全一樣;
 * 載入不到的(沒權限、沒資料)那張表就不放。唯讀,不會改任何資料。
 */

// "use server" 檔案只能匯出 async 函式,所以這個不匯出;畫面那邊(BoardBudget)用的是同一個值。
const WHOLE_PROJECT_SCOPE = "__project__";

export async function exportBudgetWorkbook(
  boardId: string,
  scope: string,
  parts: BudgetExportPart[]
): Promise<{ filename: string; base64: string } | { error: string }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  const wanted = BUDGET_EXPORT_PARTS.filter((p) => parts.includes(p));
  if (wanted.length === 0) return { error: "沒有選要匯出的內容" };

  const [board, phases] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, select: { name: true } }),
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true, color: true } }),
  ]);
  if (!board) return { error: "找不到這個看板" };
  const whole = scope === WHOLE_PROJECT_SCOPE;
  const picked = whole ? null : phases.find((p) => p.id === scope);
  if (!whole && !picked) return { error: "找不到這個階段" };
  const scopeLabel = whole ? "整個專案" : picked!.name;
  const inScope = whole ? phases : [picked!];
  const phaseName = (id: string | null) => (id === null ? "整個專案" : (phases.find((p) => p.id === id)?.name ?? ""));
  /** 階段在人力表上的先後(POC = 0、EVT1 = 1…):每張表預設都照這個排。 */
  const phaseIndex = (id: string | null) => {
    const i = id === null ? -1 : phases.findIndex((p) => p.id === id);
    return i < 0 ? null : i;
  };
  // 看不到預算金額的人:人力表與樣機計畫的載入函式自己會處理,其餘(都是金額)整個不放。
  const hidden = await hideBudgetOn(boardId, session);
  const moneyParts: BudgetExportPart[] = ["budget", "nre", "bom", "labourPlan"];

  const sheets: SheetSpec[] = [];
  for (const part of wanted) {
    if (hidden && moneyParts.includes(part)) continue;
    try {
      const built = await buildPart(part);
      if (built) sheets.push(...(Array.isArray(built) ? built : [built]));
    } catch (err) {
      console.error(`[budgetExport] ${part} 匯出失敗`, err);
    }
  }
  if (sheets.length === 0) return { error: hidden ? "你的角色看不到預算金額,沒有可以匯出的內容" : "沒有可以匯出的內容(這個範圍還沒有資料,或你沒有權限看)" };

  async function buildPart(part: BudgetExportPart): Promise<SheetSpec | SheetSpec[] | null> {
    switch (part) {
      case "budget": {
        const rows: BudgetRowInput[] = [];
        for (const phase of inScope) {
          const view = await getBudgetView({ kind: "phase", id: phase.id });
          if (!view) continue;
          for (const category of COST_CATEGORIES) {
            const line = view.summary.lines.find((l) => l.category === category);
            const nre = Math.round(view.nre.byCategory[category] ?? 0);
            if (!line || (line.budget === 0 && line.actual === 0 && line.committed === 0 && nre === 0)) continue;
            rows.push({ phase: phase.name, category, budget: line.budget, nre, actual: line.actual, committed: line.committed, remaining: line.remaining });
          }
        }
        return budgetSheet(rows, scopeLabel);
      }
      case "nre": {
        let lines: NreLineRow[];
        if (whole) lines = (await getNreProject(boardId))?.lines ?? [];
        else lines = (await getNreSheet(picked!.id))?.lines ?? [];
        return nreSheet(lines, phaseName, scopeLabel, phaseIndex);
      }
      case "labourSheet": {
        const view = await getLabourSheetView(boardId);
        if (!view) return null;
        const phaseRows = view.phases.filter((p) => whole || p.id === picked!.id);
        const variance = new Map(view.variances.map((v) => [v.phaseId, v]));
        const totals = new Map(view.sheet.byPhase.map((p) => [p.phaseId, p]));
        const phaseSheet = labourPhaseSheet(
          phaseRows.map((p) => ({
            phaseName: p.name,
            startDate: p.startDate,
            endDate: p.endDate,
            byDiscipline: totals.get(p.id)?.byDiscipline ?? [],
            actualDays: variance.get(p.id)?.actualDays ?? null,
            daysVariance: variance.get(p.id)?.daysVariance ?? null,
          })),
          view.units,
          scopeLabel
        );
        // 名額 × 月份:單一階段只放它涵蓋的月份(月份鍵是 "YYYY-MM")。
        const from = whole ? null : picked && phaseRows[0]?.startDate.slice(0, 7);
        const to = whole ? null : phaseRows[0]?.endDate.slice(0, 7);
        const months = view.sheet.months.filter((m) => !from || !to || (m >= from && m <= to));
        const matrix = labourMatrixSheet({
          months,
          units: view.units,
          slots: view.slots,
          slotTotals: new Map(view.sheet.slotTotals.map((t) => [t.slotId, t])),
          unitTotals: new Map(view.sheet.byDiscipline.map((d) => [d.discipline, d])),
          partial: !whole,
          scopeLabel,
          // 甘特圖那一塊:階段長條(照畫面上的顏色)與里程碑,跟人力表畫面最上面一樣。
          schedule: {
            phases: phaseRows.map((p) => ({ name: p.name, startDate: p.startDate, endDate: p.endDate, color: view.phaseColors[p.id] ?? "" })),
            milestoneTypes: view.milestoneTypes,
            milestones: view.milestones,
          },
        });
        return [phaseSheet, matrix];
      }
      case "proto": {
        const view = await getProtoPlanView(boardId);
        if (!view) return null;
        const machines = view.machines.filter((m) => whole || m.phaseId === picked!.id);
        const scopePhases = view.phases.filter((p) => whole || p.id === picked!.id);

        // 樣機時程:每台樣機底下是使用它的工作項,起訖日照看板上的甘特圖(開始日 + 工期)算。
        const itemIds = [...new Set(machines.flatMap((m) => m.items.map((i) => i.id)))];
        const [boardConfig, itemRows, holidays] = await Promise.all([
          prisma.board.findUnique({ where: { id: boardId }, select: { ganttStartColumnId: true, ganttDurationColumnId: true, ganttDurationMode: true } }),
          itemIds.length > 0
            ? prisma.item.findMany({
                where: { id: { in: itemIds }, boardId, deletedAt: null },
                select: { id: true, cellValues: true, assignments: { select: { user: { select: { name: true } } } } },
              })
            : Promise.resolve([]),
          listHolidays(),
        ]);
        const holidaySet = toHolidaySet(holidays);
        const taskOf = new Map(
          itemRows.map((row) => {
            const range =
              boardConfig?.ganttStartColumnId && boardConfig.ganttDurationColumnId
                ? getItemDateRange(row, boardConfig.ganttStartColumnId, boardConfig.ganttDurationColumnId, boardConfig.ganttDurationMode, holidaySet)
                : null;
            return [
              row.id,
              {
                assignees: row.assignments.map((a) => a.user.name),
                startDate: range ? range.start.toISOString().slice(0, 10) : null,
                endDate: range ? range.end.toISOString().slice(0, 10) : null,
              },
            ] as const;
          })
        );
        const timeline: ProtoTimelineMachine[] = machines.map((m) => ({
          phaseId: m.phaseId,
          phaseName: phaseName(m.phaseId),
          phaseColor: phases.find((p) => p.id === m.phaseId)?.color ?? "",
          product: m.product,
          unit: m.unit,
          label: m.label,
          tasks: m.items.map((i) => ({ name: i.name, assignees: taskOf.get(i.id)?.assignees ?? [], startDate: taskOf.get(i.id)?.startDate ?? null, endDate: taskOf.get(i.id)?.endDate ?? null })),
        }));
        return [protoPlanSheet(machines, scopePhases, scopeLabel), protoTimelineSheet(timeline, scopeLabel, phaseIndex)];
      }
      case "bom": {
        const ctx = await getBomContext(boardId);
        if (!ctx) return null;
        const boms: BomExportInput[] = [];
        const order = new Map(ctx.phases.map((p, i) => [p.id, i]));
        const sources = ctx.sources
          .filter((s) => whole || s.phaseId === picked!.id)
          .sort((a, b) => (order.get(a.phaseId) ?? 0) - (order.get(b.phaseId) ?? 0) || a.product.localeCompare(b.product));
        for (const s of sources) {
          const view = await getBomView(boardId, s.product, s.phaseId);
          if (view) boms.push({ product: s.product, phaseName: phaseName(s.phaseId), unitCostTwd: view.unitCostTwd, nodes: view.lines });
        }
        return bomSheet(boms, scopeLabel);
      }
      case "labourPlan": {
        // 人力規劃彙總是看板工作項 × 單位,不分階段:只有整個專案才放。
        if (!whole) return null;
        const view = await getLabourPlanView(boardId);
        if (!view) return null;
        return labourPlanSheet(view.summary.rows, view.units, scopeLabel);
      }
    }
  }

  const buffer = await buildBudgetWorkbook({ boardName: board.name, scopeLabel, exportedOn: taipeiTodayIso(), sheets });
  const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
  const what = wanted.length === BUDGET_EXPORT_PARTS.length ? "預算" : wanted.map((p) => PART_TITLES[p]).join("+");
  await logAudit("COST", session.userId, `匯出「${board.name}」${scopeLabel} 的預算 Excel(${sheets.map((s) => s.name).join("、")})`, boardId);
  return { filename: `${safe(board.name)}-${safe(scopeLabel)}-${safe(what)}.xlsx`, base64: buffer.toString("base64") };
}
