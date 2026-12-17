import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import type { BomLineInput } from "@/lib/bom";
import { asExtra } from "@/lib/bomColumnsServer";

/**
 * BOM 的歷史:每一份 BOM(某個產品、某個階段)每天第一次被修改之前,自動留一份「那一天開始時的樣子」(BomSnapshot DAILY);
 * 手動設的基準線(BASELINE)另外記名稱、時間與設定的人。比較 BOM 時兩邊可以各選「現在」、基準線、或某一天開始時的樣子。
 *
 * 每日快照留在「修改之前」而不是之後,是為了不要每改一格就寫一次整份 BOM——一天只寫一次,而且寫的時候還沒被動過。
 * 所以「12/17 開始時」= 12/16 最後一次修改完的樣子;要看 12/17 改完的樣子,選「12/18 開始時」或「現在」。
 * 每一個會改 BomLine 的動作,都要在動手之前呼叫 recordBomDay(bomHistory.test.ts 會掃原始碼確認沒有漏掉)。
 */

/** 每一份 BOM 最多留幾天的快照,超過的刪掉最舊的。 */
export const MAX_DAILY_SNAPSHOTS = 180;

export const dayKey = (isoDay: string): string => `day:${isoDay}`;

/** 一份 BOM 現在的內容(比較、快照共用)。 */
export async function loadBomLineInputs(boardId: string, product: string, phaseId: string): Promise<BomLineInput[]> {
  const rows = await prisma.bomLine.findMany({
    where: { boardId, product, phaseId },
    orderBy: { order: "asc" },
    select: {
      id: true,
      parentId: true,
      name: true,
      vendor: true,
      partNumber: true,
      qty: true,
      unitPrice: true,
      currency: true,
      fxRate: true,
      note: true,
      deliveryDate: true,
      extra: true,
      order: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    parentId: r.parentId,
    name: r.name,
    vendor: r.vendor,
    partNumber: r.partNumber,
    qty: Number(r.qty),
    unitPrice: Number(r.unitPrice),
    currency: r.currency,
    fxRate: Number(r.fxRate),
    note: r.note,
    deliveryDate: r.deliveryDate,
    extra: asExtra(r.extra),
    order: r.order,
  }));
}

/** 快照裡存的 JSON 讀回 BomLineInput[];形狀不對的列略過(不該發生,但不要因為一筆壞資料整個比不出來)。 */
export function parseSnapshotLines(json: unknown): BomLineInput[] {
  if (!Array.isArray(json)) return [];
  const out: BomLineInput[] = [];
  for (const raw of json) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.name !== "string") continue;
    out.push({
      id: r.id,
      parentId: typeof r.parentId === "string" ? r.parentId : null,
      name: r.name,
      vendor: typeof r.vendor === "string" ? r.vendor : "",
      partNumber: typeof r.partNumber === "string" ? r.partNumber : "",
      qty: Number(r.qty) || 0,
      unitPrice: Number(r.unitPrice) || 0,
      currency: typeof r.currency === "string" ? r.currency : "TWD",
      fxRate: Number(r.fxRate) || 1,
      note: typeof r.note === "string" ? r.note : "",
      deliveryDate: typeof r.deliveryDate === "string" ? r.deliveryDate : null,
      extra: asExtra(r.extra as Prisma.JsonValue),
      order: Number(r.order) || 0,
    });
  }
  return out;
}

/**
 * 這份 BOM 今天還沒有快照的話,留一份(今天開始時的樣子);已經有就什麼都不做。
 * 還沒有任何列的 BOM 不留(沒東西可比)。留快照失敗不能讓 BOM 存不進去,錯誤只記在伺服器日誌。
 */
export async function recordBomDay(boardId: string, phaseId: string, product: string): Promise<void> {
  try {
    const key = dayKey(taipeiTodayIso());
    const where = { boardId_phaseId_product_key: { boardId, phaseId, product, key } };
    if (await prisma.bomSnapshot.findUnique({ where, select: { id: true } })) return;
    const lines = await loadBomLineInputs(boardId, product, phaseId);
    if (lines.length === 0) return;
    try {
      await prisma.bomSnapshot.create({
        data: { boardId, phaseId, product, kind: "DAILY", key, day: taipeiTodayIso(), lines: lines as unknown as Prisma.InputJsonValue, lineCount: lines.length },
      });
    } catch (err) {
      // 兩個修改同時搶著留今天的快照:另一個先寫進去了,這邊算完成。
      if ((err as { code?: string }).code === "P2002") return;
      throw err;
    }
    // 留太多的刪掉最舊的。
    const daily = await prisma.bomSnapshot.findMany({
      where: { boardId, phaseId, product, kind: "DAILY" },
      orderBy: { createdAt: "desc" },
      skip: MAX_DAILY_SNAPSHOTS,
      select: { id: true },
    });
    if (daily.length > 0) await prisma.bomSnapshot.deleteMany({ where: { id: { in: daily.map((d) => d.id) } } });
  } catch (err) {
    console.error("[bomHistory] 留 BOM 每日快照失敗", err);
  }
}

/** 同一個動作動到好幾份 BOM(例如批次搬到別的產品 / 階段)時,每一份都留。 */
export async function recordBomDays(boardId: string, targets: { phaseId: string; product: string }[]): Promise<void> {
  const seen = new Set<string>();
  for (const t of targets) {
    const k = `${t.phaseId}\u0000${t.product}`;
    if (seen.has(k)) continue;
    seen.add(k);
    await recordBomDay(boardId, t.phaseId, t.product);
  }
}
