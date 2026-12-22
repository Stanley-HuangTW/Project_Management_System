"use server";

import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import type { NreCategory } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { logAudit } from "@/shared/lib/activityLog";
import { canEditBudget } from "@/lib/actions/budget";
import { buildNreWorkbook, parseNreWorkbook } from "@/lib/export/nreWorkbook";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { DEFAULT_CATEGORY_INFO, subjectKey, type SpendCategory } from "@/shared/lib/expenseSubjects";
import { loadCategoryInfo } from "@/shared/lib/expenseCategoryInfoServer";
import { expenseTypeOfNreCategory } from "@/shared/lib/nreSubItems";
import { loadAllSubjectDefs } from "@/shared/lib/expenseSubjectsServer";
import { loadNreSubItems } from "@/shared/lib/nreSubItemsServer";
import {
  MAX_NRE_LINES_PER_PHASE,
  NRE_LABELS,
  NRE_PROJECT_WIDE_CATEGORIES,
  NRE_SECTIONS,
  NRE_SECTION_EXPENSE_TYPE,
  matchImportSubItem,
  WHOLE_PROJECT_LABEL,
  canCoverWholeProject,
  describeNreChange,
  planNreImport,
  resolveNreAmount,
  summarizeNreByPhase,
  type NreProjectSummary,
  validateNreLine,
  type NreCategoryKey,
  type NreLineInput,
} from "@/lib/nre";

/**
 * NRE 報價單。
 *
 * 一般的列掛在預算階段上;委外設計、委外認證(費用申請的 D 委外與認證)可以不掛階段(涵蓋整個專案)。看得到這個看板的人都看得到;
 * 編輯的權限跟預算一樣(管理者、看板擁有者、該看板任一分組的 Team Leader)。
 * 這裡的金額是估算與報價的依據,不會寫進核准預算。
 * 驗證不過、沒權限一律用回傳值帶回去(伺服器動作丟出的訊息在正式環境會被遮掉)。
 */

export type NreLineRow = {
  id: string;
  category: NreCategoryKey;
  /** 掛在哪個階段;null = 涵蓋整個專案。 */
  phaseId: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string;
  basis: string;
  vendor: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  /** 已經帶入核准預算的金額(帶入當下的報價);null = 還沒帶入。 */
  appliedAmount: number | null;
  /** 子項(費用內容說明)的 id 與現在的名字;沒選或子項被刪掉就是 null / 空字串。 */
  subItemId: string | null;
  subItemName: string;
  /** 會計科目「代碼 名稱」(跟費用申請同格式);還沒指定是空字串。 */
  subject: string;
};

/** 一個子項(管理者在系統設定維護):費用內容說明,與它綁的會計科目。 */
export type NreSubItemRow = { id: string; category: NreCategoryKey; name: string; subject: string; order: number };

export type NrePhase = { id: string; name: string; /** 階段的起始日(人力表上排的),整個專案表按它排階段先後。 */ startDate?: string };

export type NreSheet = {
  boardId: string;
  phaseName: string;
  /** 這個看板的所有階段,委託開發的「範圍」下拉要用。 */
  phases: NrePhase[];
  /** 這個階段的列,加上涵蓋整個專案的委外設計 / 委外認證。 */
  lines: NreLineRow[];
  /** 每一大項底下可選的子項(全公司共用的清單)。 */
  subItems: NreSubItemRow[];
  /** 每一大項(A–E)可選的會計科目:費用申請設定頁那一類的科目清單,「代碼 名稱」一個字串,附備註。 */
  subjects: Record<string, { key: string; note: string; category?: SpendCategory }[]>;
  /** 每一大項(A–E)的標題與說明:管理者在費用申請設定頁改過的用改過的,沒改過用報價單內建的。 */
  sections: Record<string, { label: string; hint: string }>;
  canEdit: boolean;
};

export type NreProject = {
  boardId: string;
  phases: NrePhase[];
  summary: NreProjectSummary;
  /** 整個專案所有類別的每一筆(各個階段的與涵蓋整個專案的),唯讀的明細。 */
  lines: NreLineRow[];
};

function toRow(l: {
  id: string;
  category: NreCategory;
  phaseId: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string;
  basis: string | null;
  vendor: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string | null;
  appliedAmount?: number | null;
  subItemId?: string | null;
  subItem?: { name: string } | null;
  subject?: string | null;
}): NreLineRow {
  return {
    id: l.id,
    category: l.category,
    phaseId: l.phaseId,
    startDate: l.startDate,
    endDate: l.endDate,
    description: l.description,
    basis: l.basis ?? "",
    vendor: l.vendor ?? "",
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    amount: l.amount,
    note: l.note ?? "",
    appliedAmount: l.appliedAmount ?? null,
    subItemId: l.subItemId ?? null,
    subItemName: l.subItem?.name ?? "",
    subject: l.subject ?? "",
  };
}

const LINE_INCLUDE = { subItem: { select: { name: true } } } as const;
/** 涵蓋整個專案(沒有階段)的列:只有委外設計、委外認證可以。 */
const PROJECT_WIDE = { in: [...NRE_PROJECT_WIDE_CATEGORIES] };

const LINE_ORDER = [{ category: "asc" as const }, { order: "asc" as const }, { createdAt: "asc" as const }];

/** 這個看板的編輯權(跟預算一樣):用它的任何一個階段問 canEditBudget——那條規則問的是看板,不是階段。 */
async function boardEditRight(boardId: string, session: Awaited<ReturnType<typeof requireSession>>): Promise<boolean> {
  const anyPhase = await prisma.budgetPhase.findFirst({ where: { boardId }, select: { id: true } });
  return anyPhase ? canEditBudget({ kind: "phase", id: anyPhase.id }, session) : false;
}

/**
 * 整個專案的 NRE(唯讀的合計,加上每一類每一筆的明細)。看得到這個看板的人都看得到。
 * 一般的列要編輯、匯入、匯出請選單一階段。
 */
export async function getNreProject(boardId: string): Promise<NreProject | null> {
  const session = await requireSession();
  const board = await prisma.board.findUnique({ where: { id: boardId }, select: { id: true } });
  if (!board) return null;
  await requireBoardAccess(boardId, session);
  if (await hideBudgetOn(boardId, session)) return null;
  const [phases, groups, lines] = await Promise.all([
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true, startDate: true } }),
    prisma.nreLine.groupBy({ by: ["phaseId", "category"], where: { boardId }, _sum: { amount: true } }),
    prisma.nreLine.findMany({ where: { boardId }, orderBy: LINE_ORDER, include: LINE_INCLUDE }),
  ]);
  return {
    boardId,
    phases,
    summary: summarizeNreByPhase(
      phases,
      groups.map((g) => ({ phaseId: g.phaseId, category: g.category, amount: g._sum.amount ?? 0 }))
    ),
    lines: lines.map(toRow),
  };
}

export async function getNreSheet(phaseId: string): Promise<NreSheet | null> {
  const session = await requireSession();
  const phase = await prisma.budgetPhase.findUnique({ where: { id: phaseId }, select: { name: true, boardId: true } });
  if (!phase) return null;
  await requireBoardAccess(phase.boardId, session);
  if (await hideBudgetOn(phase.boardId, session)) return null;
  const [phases, lines, subItems, subjectDefs, categoryInfo] = await Promise.all([
    prisma.budgetPhase.findMany({ where: { boardId: phase.boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.nreLine.findMany({
      where: { OR: [{ phaseId }, { boardId: phase.boardId, phaseId: null, category: PROJECT_WIDE }] },
      orderBy: LINE_ORDER,
      include: LINE_INCLUDE,
    }),
    loadNreSubItems(),
    loadAllSubjectDefs(),
    loadCategoryInfo(),
  ]);
  return {
    boardId: phase.boardId,
    phaseName: phase.name,
    phases,
    lines: lines.map(toRow),
    subItems,
    sections: Object.fromEntries(
      NRE_SECTIONS.filter((s) => NRE_SECTION_EXPENSE_TYPE[s.key]).map((s) => {
        const type = NRE_SECTION_EXPENSE_TYPE[s.key];
        const info = categoryInfo[type];
        // 說明沒被改過就用報價單自己的(多了時間範圍、外部工時怎麼填這些專案管理才有的提示);改過就照改的。
        return [s.key, { label: info.name, hint: info.detail === DEFAULT_CATEGORY_INFO[type].detail ? s.hint : info.detail }];
      })
    ),
    subjects: Object.fromEntries(
      Object.entries(NRE_SECTION_EXPENSE_TYPE).map(([section, type]) => [section, subjectDefs[type].map((d) => ({ key: subjectKey(d), note: d.note, ...(d.category ? { category: d.category } : {}) }))])
    ),
    canEdit: await canEditBudget({ kind: "phase", id: phaseId }, session),
  };
}

/**
 * 匯出這個階段的報價單成 Excel(.xlsx)——這個階段的列,加上涵蓋整個專案的委託開發。
 * 看得到看板的人都能匯出;沒有任何項目就不產檔案,請使用者先填。
 */
export async function exportNreWorkbook(phaseId: string): Promise<{ filename: string; base64: string } | { error: string }> {
  const session = await requireSession();
  const phase = await prisma.budgetPhase.findUnique({
    where: { id: phaseId },
    select: { name: true, boardId: true, board: { select: { name: true } } },
  });
  if (!phase) return { error: "找不到這個階段" };
  await requireBoardAccess(phase.boardId, session);
  if (await hideBudgetOn(phase.boardId, session)) return { error: "你的角色看不到預算金額" };

  const lines = await prisma.nreLine.findMany({
    where: { OR: [{ phaseId }, { boardId: phase.boardId, phaseId: null, category: PROJECT_WIDE }] },
    orderBy: LINE_ORDER,
    include: LINE_INCLUDE,
  });
  if (lines.length === 0) return { error: "報價單還沒有任何項目,沒有東西可以匯出。" };

  const buffer = await buildNreWorkbook({
    boardName: phase.board.name,
    phaseName: phase.name,
    exportedOn: taipeiTodayIso(),
    lines: lines.map((l) => ({ ...toRow(l), scope: l.phaseId === null ? WHOLE_PROJECT_LABEL : phase.name })),
  });
  await logAudit("COST", session.userId, `匯出「${phase.board.name}」${phase.name} 的 NRE 報價單 Excel`, phase.boardId);
  const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
  return { filename: `${safe(phase.board.name)}-${safe(phase.name)}-NRE報價單.xlsx`, base64: buffer.toString("base64") };
}

/** 能編這個看板報價單的人;不能就回說明。 */
async function requireBoardEdit(boardId: string) {
  const session = await requireSession();
  const board = await prisma.board.findUnique({ where: { id: boardId }, select: { id: true, name: true } });
  if (!board) return { error: "找不到這個看板" as const };
  await requireBoardAccess(boardId, session);
  if (!(await boardEditRight(boardId, session))) {
    return { error: "權限不足:只有管理者、專案建立者與該分組的 Project Leader 可以編輯預算與報價單" as const };
  }
  return { session, board };
}

/** 要寫進資料庫的欄位:數量與單價都有時,金額以相乘為準,存的是算好的金額。 */
function lineData(input: NreLineInput) {
  return {
    category: input.category,
    phaseId: input.phaseId,
    startDate: input.startDate,
    endDate: input.endDate,
    description: input.description.trim(),
    basis: input.basis.trim() || null,
    vendor: input.vendor.trim() || null,
    quantity: input.quantity,
    unitPrice: input.unitPrice === null ? null : Math.round(input.unitPrice),
    amount: resolveNreAmount(input),
    note: input.note.trim() || null,
    // 沒給(例如 Excel 匯入沒有這兩欄)就不動,不要把已經選好的子項與科目清掉。
    ...(input.subItemId !== undefined ? { subItemId: input.subItemId } : {}),
    ...(input.subject !== undefined ? { subject: input.subject?.trim() || null } : {}),
  };
}

/** 範圍(階段或整個專案)寫成人看的字,稽核紀錄用。 */
async function scopeName(phaseId: string | null): Promise<string> {
  if (phaseId === null) return WHOLE_PROJECT_LABEL;
  return (await prisma.budgetPhase.findUnique({ where: { id: phaseId }, select: { name: true } }))?.name ?? "";
}

/** 新增(沒有 id)或修改(有 id)一列。數量與單價都有時,金額以相乘為準,存的是算好的金額。 */
export async function saveNreLine(
  boardId: string,
  input: NreLineInput & { id?: string }
): Promise<{ error?: string; id?: string }> {
  const guard = await requireBoardEdit(boardId);
  if ("error" in guard) return { error: guard.error };
  const { session } = guard;

  const invalid = validateNreLine(input);
  if (invalid) return { error: invalid };
  // 範圍只能是這個看板的階段(或整個專案)——不能把一列掛到別的看板上。
  if (input.phaseId !== null) {
    const phase = await prisma.budgetPhase.findUnique({ where: { id: input.phaseId }, select: { boardId: true } });
    if (!phase || phase.boardId !== boardId) return { error: "找不到這個階段" };
  }
  // 子項要屬於這一大項(同一個費用申請類型);掛在某個會計科目底下的,科目要對得上;選了子項又沒有指定科目,就用子項掛的科目。
  if (input.subItemId) {
    const sub = await prisma.nreSubItem.findUnique({ where: { id: input.subItemId }, select: { category: true, subject: true } });
    if (!sub) return { error: "找不到這個子項(可能已被管理者刪除)" };
    if (expenseTypeOfNreCategory(sub.category) !== expenseTypeOfNreCategory(input.category)) return { error: "這個子項不屬於這一大項" };
    if (input.subject === undefined) input = { ...input, subject: sub.subject };
    else if (sub.subject && (input.subject ?? "").trim() !== sub.subject) return { error: `這個子項掛在會計科目「${sub.subject}」底下,請先選那個科目` };
  }
  const data = lineData(input);
  const where = input.phaseId === null ? { boardId, phaseId: null } : { boardId, phaseId: input.phaseId };
  const scope = await scopeName(input.phaseId);

  if (input.id) {
    const existing = await prisma.nreLine.findUnique({ where: { id: input.id }, select: { boardId: true, amount: true, phaseId: true, category: true, appliedAmount: true } });
    if (!existing || existing.boardId !== boardId) return { error: "找不到這一列" };
    // 已經進了核准預算的報價,費用類別改了就跟當初帶入的那一類對不上,要先請管理者退回申請。
    if (existing.appliedAmount !== null && existing.category !== input.category) {
      return { error: "這一筆已經進了核准預算,不能改成別的類別;請管理者先在預算頁「退回申請」。" };
    }
    // 換了範圍的話,排到新範圍這一類的最後面。
    const moved = existing.phaseId !== input.phaseId;
    const last = moved
      ? await prisma.nreLine.findFirst({ where: { ...where, category: input.category }, orderBy: { order: "desc" }, select: { order: true } })
      : null;
    await prisma.nreLine.update({ where: { id: input.id }, data: moved ? { ...data, order: (last?.order ?? -1) + 1 } : data });
    await logAudit("COST", session.userId, `${scope} 的 NRE 報價單「${data.description}」:${existing.amount} → ${data.amount} 元`, boardId);
    return { id: input.id };
  }

  const [count, last] = await Promise.all([
    prisma.nreLine.count({ where }),
    prisma.nreLine.findFirst({ where: { ...where, category: input.category }, orderBy: { order: "desc" }, select: { order: true } }),
  ]);
  if (count >= MAX_NRE_LINES_PER_PHASE) return { error: `一個階段(或整個專案)的報價單最多 ${MAX_NRE_LINES_PER_PHASE} 列` };
  const created = await prisma.nreLine.create({
    data: { ...data, boardId, order: (last?.order ?? -1) + 1, createdById: session.userId },
  });
  await logAudit("COST", session.userId, `${scope} 的 NRE 報價單新增「${data.description}」${data.amount} 元`, boardId);
  return { id: created.id };
}

export async function deleteNreLine(boardId: string, lineId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const guard = await requireBoardEdit(boardId);
  if ("error" in guard) return { error: guard.error };
  const { session } = guard;
  const existing = await prisma.nreLine.findUnique({
    where: { id: lineId },
    select: { boardId: true, phaseId: true, description: true, amount: true },
  });
  if (!existing || existing.boardId !== boardId) return { error: "找不到這一列" };
  await prisma.nreLine.delete({ where: { id: lineId } });
  await logAudit(
    "COST",
    session.userId,
    `${await scopeName(existing.phaseId)} 的 NRE 報價單刪除「${existing.description}」${existing.amount} 元`,
    boardId
  );
  return {};
}

export type NreImportResult = {
  /** false = 只是預覽,什麼都還沒寫。 */
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  /** 報價單裡有、Excel 完全沒提到的列數(維持原樣,不刪)。 */
  untouched: number;
  /** 逐筆的變動說明(新增、更新改了什麼),給匯入前的確認用。 */
  changes: string[];
  /** 讀不進來的列(整列略過)與原因。 */
  warnings: string[];
  error?: string;
};

/** 20MB,跟其他匯入上限一致。 */
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function importFailure(error: string, warnings: string[] = []): NreImportResult {
  return { applied: false, created: 0, updated: 0, unchanged: 0, untouched: 0, changes: [], warnings, error };
}

/**
 * 匯入報價單 Excel(匯出的版面)。比對規則:同一類別、同一個範圍(階段或整個專案)、同一個細項說明是同一列——
 * 內容一樣不動、不一樣就更新、Excel 才有的新增;報價單裡有、Excel 沒提到的列維持原樣,不刪。
 * 委託開發那一類的「範圍」欄寫這個階段的名字或「整個專案」;寫別的階段會略過那一列(請到那個階段匯入)。
 *
 * apply = false 只算出會變什麼(預覽),給畫面確認;確認之後再用 apply = true 真的寫入。
 * 只有能編預算的人可以匯入。
 */
export async function importNreWorkbook(phaseId: string, base64: string, apply: boolean): Promise<NreImportResult> {
  const phase = await prisma.budgetPhase.findUnique({ where: { id: phaseId }, select: { name: true, boardId: true } });
  if (!phase) return importFailure("找不到這個階段");
  const guard = await requireBoardEdit(phase.boardId);
  if ("error" in guard) return importFailure(guard.error ?? "無法匯入");
  const { session } = guard;

  if (base64.length * 0.75 > MAX_UPLOAD_BYTES) return importFailure("檔案太大了(上限 20MB)");
  const parsed = await parseNreWorkbook(Buffer.from(base64, "base64"));
  if (parsed.error) return importFailure(parsed.error);
  if (parsed.lines.length === 0) {
    return importFailure(
      "這份 Excel 裡找不到報價單的項目。請用「匯出 Excel」下載的檔案改好之後再匯入(每一類的區塊表頭,第一格要是類別名稱,例如「模具與治具」)。",
      parsed.warnings
    );
  }

  // 範圍欄位的字轉成階段:空白或這個階段的名字 = 這個階段,「整個專案」= null,其他略過。
  const warnings = [...parsed.warnings];
  const incoming: NreLineInput[] = [];
  const subItems = await prisma.nreSubItem.findMany({ select: { id: true, category: true, name: true, subject: true } });
  for (const { row, scope, subItemName, ...rest } of parsed.lines) {
    // 子項欄:空白 = 清掉;寫了名字就找這一類、這個會計科目底下同名的子項(見 matchImportSubItem),找不到或分不出來略過(不動原本選的),會計科目欄沒寫就跟著子項。
    let subItemId: string | null | undefined;
    let subject = rest.subject;
    if (subItemName !== undefined) {
      if (subItemName === "") subItemId = null;
      else {
        const match = matchImportSubItem(subItems, rest.category, subItemName, subject ?? undefined);
        if ("sub" in match) {
          subItemId = match.sub.id;
          if (subject === undefined) subject = match.sub.subject ?? "";
        } else if (match.problem === "ambiguous") {
          warnings.push(`第 ${row} 列「${rest.description}」的子項「${subItemName}」在好幾個會計科目底下都有,請在「會計科目」欄寫清楚是哪一個;子項維持原樣(新增的列就沒有子項)。`);
        } else {
          warnings.push(`第 ${row} 列「${rest.description}」的子項「${subItemName}」不是「${NRE_LABELS[rest.category]}」${subject ? `、會計科目「${subject}」` : ""}底下的子項,子項維持原樣(新增的列就沒有子項)。`);
        }
      }
    }
    const name = (scope ?? "").trim();
    let linePhaseId: string | null;
    if (!canCoverWholeProject(rest.category) || name === "" || name === phase.name) linePhaseId = phaseId;
    else if (name === WHOLE_PROJECT_LABEL) linePhaseId = null;
    else {
      warnings.push(`第 ${row} 列「${rest.description}」的範圍「${name}」不是這個階段(${phase.name})或「${WHOLE_PROJECT_LABEL}」,略過(請到那個階段匯入)。`);
      continue;
    }
    incoming.push({ ...rest, phaseId: linePhaseId, ...(subItemId !== undefined ? { subItemId } : {}), ...(subject !== undefined ? { subject } : {}) });
  }
  if (incoming.length === 0) return importFailure("這份 Excel 裡沒有可以匯入的列。", warnings);

  const rows = await prisma.nreLine.findMany({
    where: { OR: [{ phaseId }, { boardId: phase.boardId, phaseId: null, category: PROJECT_WIDE }] },
    orderBy: LINE_ORDER,
    include: LINE_INCLUDE,
  });
  const existing = rows.map(toRow);
  const plan = planNreImport(existing, incoming);

  const currentCount = (id: string | null) => existing.filter((l) => l.phaseId === id).length;
  for (const id of new Set(plan.creates.map((c) => c.phaseId))) {
    const adding = plan.creates.filter((c) => c.phaseId === id).length;
    if (currentCount(id) + adding > MAX_NRE_LINES_PER_PHASE) {
      return importFailure(`匯入之後會超過上限(一個階段或整個專案的報價單最多 ${MAX_NRE_LINES_PER_PHASE} 列,現有 ${currentCount(id)} 列、要新增 ${adding} 列)`, warnings);
    }
  }

  const money = (n: number) => Math.round(n).toLocaleString("zh-TW");
  const nameOf = (id: string | null) => (id === null ? WHOLE_PROJECT_LABEL : phase.name);
  const changes = [
    ...plan.creates.map((c) => `新增:[${NRE_LABELS[c.category]}] ${c.description.trim()} — ${money(resolveNreAmount(c))} 元`),
    ...plan.updates.map(
      (u) =>
        `更新:[${NRE_LABELS[u.input.category]}] ${u.input.description.trim()}(${describeNreChange(u.before, u.input, nameOf, (id) => subItems.find((s) => s.id === id)?.name ?? "(已刪除)")})`
    ),
  ];
  const result: NreImportResult = {
    applied: false,
    created: plan.creates.length,
    updated: plan.updates.length,
    unchanged: plan.unchanged,
    untouched: plan.untouched.length,
    changes,
    warnings,
  };
  if (!apply || (plan.creates.length === 0 && plan.updates.length === 0)) return result;

  // 新增的排在該範圍、該類別現有的最後面,維持 Excel 裡的先後。
  const nextOrder = new Map<string, number>();
  const orderKey = (id: string | null, category: string) => `${id ?? ""}\u0000${category}`;
  const maxOrder = await prisma.nreLine.groupBy({
    by: ["phaseId", "category"],
    where: { OR: [{ phaseId }, { boardId: phase.boardId, phaseId: null, category: PROJECT_WIDE }] },
    _max: { order: true },
  });
  for (const m of maxOrder) nextOrder.set(orderKey(m.phaseId, m.category), (m._max.order ?? -1) + 1);

  await prisma.$transaction([
    ...plan.updates.map((u) => prisma.nreLine.update({ where: { id: u.id }, data: lineData(u.input) })),
    ...plan.creates.map((input) => {
      const key = orderKey(input.phaseId, input.category);
      const order = nextOrder.get(key) ?? 0;
      nextOrder.set(key, order + 1);
      return prisma.nreLine.create({ data: { ...lineData(input), boardId: phase.boardId, order, createdById: session.userId } });
    }),
  ]);
  await logAudit(
    "COST",
    session.userId,
    `${phase.name} 匯入 NRE 報價單 Excel:新增 ${plan.creates.length} 列、更新 ${plan.updates.length} 列`,
    phase.boardId
  );
  return { ...result, applied: true };
}
