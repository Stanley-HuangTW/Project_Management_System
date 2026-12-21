"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { COST_CATEGORIES } from "@/lib/budget";
import { getBudgetView } from "@/lib/actions/budget";
import { getBudgetApproval } from "@/lib/actions/budgetApproval";
import { estimateByCategory } from "@/lib/budgetEstimate";
import { estimateSheet } from "@/lib/export/estimateExportSheet";
import { WHOLE_PROJECT_LABEL } from "@/lib/nre";
import { getNreProject, getNreSheet, type NreLineRow } from "@/lib/actions/nre";
import { getLabourSheetView } from "@/lib/actions/labourSheet";
import { getProtoPlanView } from "@/lib/actions/protoPlan";
import { getBomContext, getBomView } from "@/lib/actions/bom";
import { getLabourPlanView } from "@/lib/actions/labourPlan";
import { buildBudgetWorkbook, type SheetSpec } from "@/lib/export/budgetWorkbook";
import { protoPlanSheet, protoTimelineSheet } from "@/lib/export/protoExportSheets";
import { loadProtoTimeline } from "@/lib/protoTimelineLoad";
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
  const moneyParts: BudgetExportPart[] = ["budget", "estimate", "nre", "bom", "labourPlan"];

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
        const approval = await getBudgetApproval({ kind: "board", id: boardId });
        for (const phase of inScope) {
          const view = await getBudgetView({ kind: "phase", id: phase.id });
          if (!view) continue;
          // 預估費用 = NRE 報價 + 研發人力 / 樣機製作的估算。
          const estimate = estimateByCategory(view.nre, approval.rows.filter((r) => r.phaseId === phase.id));
          for (const category of COST_CATEGORIES) {
            const line = view.summary.lines.find((l) => l.category === category);
            const nre = estimate[category]?.total ?? 0;
            // 沒有金額的類別也列(金額 0),整張表是完整的三階。
            rows.push({
              phase: phase.name,
              category,
              budget: line?.budget ?? 0,
              nre,
              actual: line?.actual ?? 0,
              committed: line?.committed ?? 0,
              remaining: line?.remaining ?? 0,
            });
          }
        }
        return budgetSheet(rows, scopeLabel, { phases: inScope.map((p) => p.name), whole });
      }
      case "estimate": {
        let lines: NreLineRow[];
        if (whole) lines = (await getNreProject(boardId))?.lines ?? [];
        else lines = (await getNreSheet(picked!.id))?.lines ?? [];
        const approval = await getBudgetApproval({ kind: "board", id: boardId });
        const approvedRows = approval.rows.filter((r) => whole || r.phaseId === picked!.id);
        const labour = approvedRows
          .filter((r) => r.category === "LABOUR" && r.estimate > 0)
          .map((r) => ({ phaseId: r.phaseId, amount: Math.round(r.estimate), applied: r.approved >= r.estimate }));
        // 樣機製作:每個階段、產品、用途單位的台數 × 那個產品在那個階段的 BOM 單台成本。
        const protoView = await getProtoPlanView(boardId);
        const ctx = await getBomContext(boardId);
        const proto: { phaseId: string; product: string; unit: string; qty: number; unitCost: number; applied: boolean }[] = [];
        if (protoView && ctx) {
          const unitCost = new Map<string, number>();
          for (const s of ctx.sources.filter((x) => whole || x.phaseId === picked!.id)) {
            const bom = await getBomView(boardId, s.product, s.phaseId);
            if (bom) unitCost.set(`${s.phaseId}|${s.product}`, bom.unitCostTwd);
          }
          const counts = new Map<string, { phaseId: string; product: string; unit: string; qty: number }>();
          for (const m of protoView.machines.filter((x) => whole || x.phaseId === picked!.id)) {
            const k = `${m.phaseId}|${m.product}|${m.unit}`;
            const cur = counts.get(k);
            if (cur) cur.qty++;
            else counts.set(k, { phaseId: m.phaseId, product: m.product, unit: m.unit, qty: 1 });
          }
          for (const c of counts.values()) {
            const cost = unitCost.get(`${c.phaseId}|${c.product}`);
            if (cost === undefined) continue;
            const mat = approvedRows.find((r) => r.category === "MATERIAL" && r.phaseId === c.phaseId);
            proto.push({ ...c, unitCost: cost, applied: !!mat && mat.approved >= mat.estimate });
          }
        }
        return estimateSheet({ nreLines: lines, labour, proto, phaseName, phaseIndex, scopeLabel, wholeProjectLabel: WHOLE_PROJECT_LABEL });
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
        const timeline = await loadProtoTimeline(boardId, machines, phases);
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
