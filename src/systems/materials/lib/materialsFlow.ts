import type { Checked } from "@/systems/materials/lib/materials";

/**
 * 備料申請 → 採購 → 追蹤 的流程規則。純函式,不碰資料庫,規則集中在這裡,畫面與 Server Action 都問它。
 *
 * 明細狀態:待處理 → 採購處理中 → 已下單 → 部分到貨 → 已到貨;旁支:暫緩、退回申請人、取消。
 * 申請單的狀態由明細推算(deriveRequestStatus),不手改。採購單在 ERP 開,這裡只記 ERP 採購單號、廠商、預計到貨日。
 */

export type LineStatus = "PENDING" | "QUOTING" | "ORDERED" | "PARTIAL" | "RECEIVED" | "ON_HOLD" | "RETURNED" | "CANCELED";
export type RequestStatus = "DRAFT" | "SUBMITTED" | "IN_PROGRESS" | "DONE" | "CANCELED";

export const LINE_STATUSES: LineStatus[] = ["PENDING", "QUOTING", "ORDERED", "PARTIAL", "RECEIVED", "ON_HOLD", "RETURNED", "CANCELED"];

export const LINE_STATUS_LABELS: Record<LineStatus, string> = {
  PENDING: "待處理",
  QUOTING: "採購處理中",
  ORDERED: "已下單",
  PARTIAL: "部分到貨",
  RECEIVED: "已到貨",
  ON_HOLD: "暫緩",
  RETURNED: "退回申請人",
  CANCELED: "已取消",
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  DRAFT: "草稿",
  SUBMITTED: "已送出",
  IN_PROGRESS: "處理中",
  DONE: "已完成",
  CANCELED: "已取消",
};

/** 這一筆已經結束(不用再追):已到貨或取消。 */
export function isLineClosed(status: LineStatus): boolean {
  return status === "RECEIVED" || status === "CANCELED";
}

/** 採購能把一筆從某個狀態改成哪些狀態(含「還在同一個狀態、只是更新資料」,例如再到一批貨)。 */
const BUYER_TRANSITIONS: Record<LineStatus, LineStatus[]> = {
  PENDING: ["QUOTING", "ORDERED", "ON_HOLD", "RETURNED", "CANCELED"],
  QUOTING: ["QUOTING", "ORDERED", "ON_HOLD", "RETURNED", "CANCELED"],
  ORDERED: ["ORDERED", "PARTIAL", "RECEIVED", "ON_HOLD", "CANCELED"],
  PARTIAL: ["PARTIAL", "RECEIVED", "ON_HOLD", "CANCELED"],
  ON_HOLD: ["ON_HOLD", "QUOTING", "ORDERED", "RETURNED", "CANCELED"],
  RETURNED: ["CANCELED"],
  // 到貨登錯了可以改回來;已取消的不能復活(請申請人重新申請)。
  RECEIVED: ["PARTIAL", "ORDERED"],
  CANCELED: [],
};

export function buyerTargets(from: LineStatus): LineStatus[] {
  return BUYER_TRANSITIONS[from];
}

export function canBuyerMove(from: LineStatus, to: LineStatus): boolean {
  return BUYER_TRANSITIONS[from].includes(to);
}

/** 申請人能改明細內容:草稿時全部都能改;送出之後只有被退回的那幾筆(改完再送回去)。 */
export function canRequesterEditLine(requestStatus: RequestStatus, lineStatus: LineStatus): boolean {
  return requestStatus === "DRAFT" || lineStatus === "RETURNED";
}

/** 申請人能取消的:還沒下單的(已下單的要請採購處理)。 */
export function canRequesterCancelLine(lineStatus: LineStatus): boolean {
  return lineStatus === "PENDING" || lineStatus === "QUOTING" || lineStatus === "ON_HOLD" || lineStatus === "RETURNED";
}

/** 申請單的狀態:沒送出是草稿;全部取消 = 已取消;全部結束 = 已完成;還有任何一筆動過 = 處理中;都沒人動 = 已送出。 */
export function deriveRequestStatus(submitted: boolean, lines: { status: LineStatus }[]): RequestStatus {
  if (!submitted) return "DRAFT";
  if (lines.length === 0) return "SUBMITTED";
  if (lines.every((l) => l.status === "CANCELED")) return "CANCELED";
  if (lines.every((l) => isLineClosed(l.status))) return "DONE";
  if (lines.every((l) => l.status === "PENDING")) return "SUBMITTED";
  return "IN_PROGRESS";
}

export type Progress = {
  /** 沒取消的筆數。 */
  total: number;
  pending: number;
  /** 採購處理中、暫緩、退回(還沒下單,但有人在處理或在等申請人)。 */
  working: number;
  /** 已下單、部分到貨(貨在路上)。 */
  ordered: number;
  received: number;
  canceled: number;
};

export function progressOf(lines: { status: LineStatus }[]): Progress {
  const p: Progress = { total: 0, pending: 0, working: 0, ordered: 0, received: 0, canceled: 0 };
  for (const l of lines) {
    if (l.status === "CANCELED") {
      p.canceled++;
      continue;
    }
    p.total++;
    if (l.status === "PENDING") p.pending++;
    else if (l.status === "QUOTING" || l.status === "ON_HOLD" || l.status === "RETURNED") p.working++;
    else if (l.status === "ORDERED" || l.status === "PARTIAL") p.ordered++;
    else p.received++;
  }
  return p;
}

/** 逾期:還沒結束、需求日已過。晚到:預計到貨日比需求日還晚(下單後才看得出來)。 */
export function timeliness(line: { status: LineStatus; neededBy: string | null; etaDate: string | null }, today: string): { overdue: boolean; late: boolean } {
  if (isLineClosed(line.status)) return { overdue: false, late: false };
  return {
    overdue: !!line.neededBy && line.neededBy < today,
    late: !!line.neededBy && !!line.etaDate && line.etaDate > line.neededBy,
  };
}

export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ───────────── 採購更新備料狀態 ─────────────

export type LineState = {
  status: LineStatus;
  qty: number;
  vendorId: string | null;
  vendorText: string;
  poNo: string;
  orderedAt: string | null;
  etaDate: string | null;
  receivedQty: number;
  receivedAt: string | null;
  buyerNote: string;
};

/** 採購這一次要改的資料;沒給的欄位(undefined)維持原值。 */
export type LinePatch = {
  vendorId?: string | null;
  vendorText?: string;
  poNo?: string;
  orderedAt?: string | null;
  etaDate?: string | null;
  receivedQty?: number | null;
  receivedAt?: string | null;
  /** 暫緩 / 退回 / 取消的原因,或這次更新的備註。 */
  reason?: string;
};

const REASON_REQUIRED: LineStatus[] = ["ON_HOLD", "RETURNED", "CANCELED"];

function trimmed(s: string | undefined, fallback: string): string {
  return s === undefined ? fallback : s.replace(/\s+/g, " ").trim();
}

/** 採購把一筆改成某個狀態:檢查能不能改、必填資料有沒有,回改完之後的整筆狀態(不寫資料庫)。 */
export function applyBuyerUpdate(current: LineState, to: LineStatus, patch: LinePatch, today: string): Checked<LineState> {
  if (!canBuyerMove(current.status, to)) {
    return { ok: false, error: `「${LINE_STATUS_LABELS[current.status]}」不能直接改成「${LINE_STATUS_LABELS[to]}」` };
  }
  const next: LineState = {
    ...current,
    status: to,
    vendorId: patch.vendorId === undefined ? current.vendorId : patch.vendorId,
    vendorText: trimmed(patch.vendorText, current.vendorText),
    poNo: trimmed(patch.poNo, current.poNo),
    orderedAt: patch.orderedAt === undefined ? current.orderedAt : patch.orderedAt,
    etaDate: patch.etaDate === undefined ? current.etaDate : patch.etaDate,
    receivedQty: patch.receivedQty === undefined || patch.receivedQty === null ? current.receivedQty : patch.receivedQty,
    receivedAt: patch.receivedAt === undefined ? current.receivedAt : patch.receivedAt,
  };
  for (const [label, v] of [["下單日", next.orderedAt], ["預計到貨日", next.etaDate], ["到貨日", next.receivedAt]] as const) {
    if (v && !isIsoDate(v)) return { ok: false, error: `${label}的日期格式不對(要 YYYY-MM-DD)` };
  }
  if (!Number.isFinite(next.receivedQty) || next.receivedQty < 0) return { ok: false, error: "已到數量必須是 0 以上的數字" };

  const reason = trimmed(patch.reason, "");
  if (REASON_REQUIRED.includes(to) && !reason) return { ok: false, error: `改成「${LINE_STATUS_LABELS[to]}」要填原因` };
  if (reason) next.buyerNote = reason;

  if (to === "ORDERED") {
    if (!next.vendorId && !next.vendorText) return { ok: false, error: "下單要填廠商" };
    if (!next.etaDate) return { ok: false, error: "下單要填預計到貨日" };
    next.orderedAt ??= today;
    // 從「已到貨」改回「已下單」:到貨的紀錄清掉。
    if (current.status === "RECEIVED" || current.status === "PARTIAL") {
      next.receivedQty = 0;
      next.receivedAt = null;
    }
  } else if (to === "PARTIAL") {
    if (!(next.receivedQty > 0) || next.receivedQty >= next.qty) return { ok: false, error: `部分到貨的已到數量要大於 0、小於申請數量 ${next.qty}` };
    next.receivedAt ??= today;
  } else if (to === "RECEIVED") {
    if (next.receivedQty < next.qty) next.receivedQty = next.qty;
    next.receivedAt ??= today;
  }
  return { ok: true, value: next };
}

// ───────────── 申請單的內容檢查 ─────────────

export type RequestLineInput = {
  partId?: string | null;
  partNoText?: string | null;
  name?: string | null;
  spec?: string | null;
  qty: number | string;
  unit?: string | null;
  neededBy?: string | null;
  note?: string | null;
  bomLineId?: string | null;
};

export type RequestInput = {
  title: string;
  purpose?: string | null;
  boardId?: string | null;
  phaseId?: string | null;
  product?: string | null;
  neededBy?: string | null;
  urgent?: boolean;
  lines: RequestLineInput[];
};

export type CleanRequestLine = {
  partId: string | null;
  partNoText: string;
  name: string;
  spec: string;
  qty: number;
  unit: string;
  neededBy: string | null;
  note: string;
  bomLineId: string | null;
};

export type CleanRequest = {
  title: string;
  purpose: string;
  boardId: string | null;
  phaseId: string | null;
  product: string;
  neededBy: string | null;
  urgent: boolean;
  lines: CleanRequestLine[];
};

export const REQUEST_LIMITS = { maxLines: 300, title: 120, purpose: 1000, name: 200, spec: 500, note: 500, maxQty: 1_000_000_000 } as const;

const one = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
const multi = (v: string | null | undefined) => (v ?? "").replace(/\r\n?/g, "\n").trim();

/** 檢查一筆明細(label 是錯誤訊息開頭,例如「第 2 筆」)。要連料號主檔的明細,品名等欄位請呼叫端先用主檔補齊。 */
export function validateLine(l: RequestLineInput, label: string): Checked<CleanRequestLine> {
  const where = label;
  const name = one(l.name);
  if (!name) return { ok: false, error: `${where}:請填品名(或選一個料號)` };
  if (name.length > REQUEST_LIMITS.name) return { ok: false, error: `${where}:品名太長了` };
  const qty = typeof l.qty === "number" ? l.qty : Number(String(l.qty).replace(/[,\s]/g, ""));
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: `${where}:數量要大於 0` };
  if (qty > REQUEST_LIMITS.maxQty) return { ok: false, error: `${where}:數量太大了` };
  const lineNeeded = one(l.neededBy) || null;
  if (lineNeeded && !isIsoDate(lineNeeded)) return { ok: false, error: `${where}:需求日的日期格式不對` };
  const spec = multi(l.spec);
  const note = multi(l.note);
  if (spec.length > REQUEST_LIMITS.spec) return { ok: false, error: `${where}:規格太長了` };
  if (note.length > REQUEST_LIMITS.note) return { ok: false, error: `${where}:備註太長了` };
  return {
    ok: true,
    value: {
      partId: l.partId || null,
      partNoText: one(l.partNoText),
      name,
      spec,
      qty: Math.round(qty * 1000) / 1000,
      unit: one(l.unit) || "pcs",
      neededBy: lineNeeded,
      note,
      bomLineId: l.bomLineId || null,
    },
  };
}

/** 草稿存檔與送出共用;送出要求至少一筆明細。 */
export function validateRequest(input: RequestInput, opts: { submit: boolean }): Checked<CleanRequest> {
  const title = one(input.title);
  if (!title) return { ok: false, error: "請填申請事由 / 標題" };
  if (title.length > REQUEST_LIMITS.title) return { ok: false, error: `標題太長了(最多 ${REQUEST_LIMITS.title} 個字)` };
  const purpose = multi(input.purpose);
  if (purpose.length > REQUEST_LIMITS.purpose) return { ok: false, error: `說明太長了(最多 ${REQUEST_LIMITS.purpose} 個字)` };
  const neededBy = one(input.neededBy) || null;
  if (neededBy && !isIsoDate(neededBy)) return { ok: false, error: "需求日的日期格式不對" };
  if (input.lines.length > REQUEST_LIMITS.maxLines) return { ok: false, error: `明細最多 ${REQUEST_LIMITS.maxLines} 筆` };
  if (opts.submit && input.lines.length === 0) return { ok: false, error: "至少要有一筆明細才能送出" };

  const lines: CleanRequestLine[] = [];
  for (let i = 0; i < input.lines.length; i++) {
    const checked = validateLine(input.lines[i], `第 ${i + 1} 筆`);
    if (!checked.ok) return checked;
    lines.push(checked.value);
  }
  return {
    ok: true,
    value: {
      title,
      purpose,
      boardId: input.boardId || null,
      phaseId: input.phaseId || null,
      product: one(input.product),
      neededBy,
      urgent: !!input.urgent,
      lines,
    },
  };
}

// ───────────── 從 BOM 帶入 ─────────────

export type BomRow = { id: string; parentId: string | null; name: string; vendor: string; partNumber: string; qty: number; deliveryDate: string | null; order: number };

export type BomNeed = {
  bomLineId: string;
  name: string;
  partNumber: string;
  vendor: string;
  /** 一台要幾個:從最上層一路乘下來(子集要 2 個、子集裡這顆要 3 個 = 6)。 */
  perUnitQty: number;
  /** 在 BOM 裡的位置,例如「主機板 › 電源模組」,讓人看得出是哪裡的料。 */
  path: string;
  deliveryDate: string | null;
};

/**
 * 一份 BOM 要備的料 = 葉節點(沒有子項目的列;有子項目的是子集,它的料在底下)。
 * 掛在不存在的上層、或繞成圈的列不算(跟 BOM 的總價一樣不納入)。不碰資料庫。
 */
export function bomLeafNeeds(rows: BomRow[]): BomNeed[] {
  const children = new Map<string | null, BomRow[]>();
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const key = r.parentId !== null && ids.has(r.parentId) ? r.parentId : r.parentId === null ? null : "__orphan__";
    if (key === "__orphan__") continue;
    const list = children.get(key) ?? [];
    list.push(r);
    children.set(key, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order);

  const out: BomNeed[] = [];
  const stack: { row: BomRow; qty: number; path: string[] }[] = [];
  const roots = children.get(null) ?? [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push({ row: roots[i], qty: roots[i].qty, path: [] });
  while (stack.length > 0) {
    const { row, qty, path } = stack.pop()!;
    const kids = children.get(row.id) ?? [];
    if (kids.length === 0) {
      out.push({
        bomLineId: row.id,
        name: row.name,
        partNumber: row.partNumber,
        vendor: row.vendor,
        perUnitQty: Math.round(qty * 1000) / 1000,
        path: path.join(" › "),
        deliveryDate: row.deliveryDate,
      });
      continue;
    }
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ row: kids[i], qty: qty * kids[i].qty, path: [...path, row.name] });
  }
  return out;
}

/** 帶入的數量 = 一台要幾個 × 樣機計畫排的台數(沒排就當 1 台,畫面要提醒)。 */
export function bomRequestQty(perUnitQty: number, units: number): number {
  return Math.round(perUnitQty * Math.max(units, 1) * 1000) / 1000;
}
