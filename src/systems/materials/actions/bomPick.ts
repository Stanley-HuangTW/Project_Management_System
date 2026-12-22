"use server";

import { prisma } from "@/shared/lib/prisma";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { UserError } from "@/shared/lib/userError";
import { hideBudgetOn } from "@/lib/budgetAccessServer";
import { partKeyOf } from "@/systems/materials/lib/materials";
import { bomLeafNeeds, bomRequestQty, type BomNeed } from "@/systems/materials/lib/materialsFlow";
import { requireMaterialsActor } from "@/systems/materials/lib/materialsServer";

/** BOM 帶入:跟 BOM 頁一樣,被限制看預算金額的人看不到那個專案的 BOM(BOM 有單價)。這裡也不帶單價。 */
async function requireBomAccess(boardId: string) {
  const { session } = await requireMaterialsActor();
  await requireBoardAccess(boardId, session);
  if (await hideBudgetOn(boardId, session)) throw new UserError("你的權限看不到這個專案的 BOM,不能從 BOM 帶入");
  return session;
}

export type BomPickPhase = { id: string; name: string; products: { product: string; lineCount: number; units: number }[] };

/** 這個專案有 BOM 的階段與產品(各自幾列、樣機計畫排幾台)。 */
export async function loadBomPick(boardId: string): Promise<BomPickPhase[]> {
  await requireBomAccess(boardId);
  const [phases, groups, plans] = await Promise.all([
    prisma.budgetPhase.findMany({ where: { boardId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.bomLine.groupBy({ by: ["phaseId", "product"], where: { boardId }, _count: { _all: true } }),
    prisma.protoPlan.groupBy({ by: ["phaseId", "product"], where: { boardId }, _sum: { qty: true } }),
  ]);
  const units = new Map(plans.map((p) => [`${p.phaseId}\u0000${p.product}`, p._sum.qty ?? 0]));
  return phases
    .map((ph) => ({
      id: ph.id,
      name: ph.name,
      products: groups
        .filter((g) => g.phaseId === ph.id)
        .map((g) => ({ product: g.product, lineCount: g._count._all, units: units.get(`${ph.id}\u0000${g.product}`) ?? 0 }))
        .sort((a, b) => a.product.localeCompare(b.product)),
    }))
    .filter((ph) => ph.products.length > 0);
}

export type BomPickNeed = BomNeed & {
  /** 建議的申請數量(單台用量 × 台數)。 */
  qty: number;
  /** BOM 上的料號對得到料號主檔(啟用中)時的主檔資料。 */
  partId: string | null;
  partNo: string;
  unit: string;
};

/** 某個產品、某個階段的 BOM 要備的料(葉節點),數量已乘上樣機計畫的台數。 */
export async function loadBomNeeds(boardId: string, phaseId: string, product: string): Promise<{ needs: BomPickNeed[]; units: number }> {
  await requireBomAccess(boardId);
  const [rows, plan] = await Promise.all([
    prisma.bomLine.findMany({
      where: { boardId, phaseId, product },
      select: { id: true, parentId: true, name: true, vendor: true, partNumber: true, qty: true, deliveryDate: true, order: true },
    }),
    prisma.protoPlan.aggregate({ where: { boardId, phaseId, product }, _sum: { qty: true } }),
  ]);
  const units = plan._sum.qty ?? 0;
  const needs = bomLeafNeeds(rows.map((r) => ({ ...r, qty: Number(r.qty) })));
  const keys = [...new Set(needs.flatMap((n) => (n.partNumber.trim() ? [partKeyOf(n.partNumber)] : [])))];
  const parts = keys.length > 0 ? await prisma.matPart.findMany({ where: { partKey: { in: keys }, active: true }, select: { id: true, partNo: true, partKey: true, unit: true } }) : [];
  const byKey = new Map(parts.map((p) => [p.partKey, p]));
  return {
    units,
    needs: needs.map((n) => {
      const part = n.partNumber.trim() ? byKey.get(partKeyOf(n.partNumber)) : undefined;
      return { ...n, qty: bomRequestQty(n.perUnitQty, units), partId: part?.id ?? null, partNo: part?.partNo ?? n.partNumber, unit: part?.unit ?? "pcs" };
    }),
  };
}
