import { redirect } from "next/navigation";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import type { SessionPayload } from "@/shared/lib/jwt";
import { UserError } from "@/shared/lib/userError";
import type { MaterialsRole } from "@/shared/lib/userSystemRoles";
import { canEditMasterData, effectiveMaterialsRole, vendorDisplayCode } from "@/systems/materials/lib/materials";

/**
 * 物料採購系統的存取與資料載入(伺服器端)。不在 "use server" 檔案裡:那裡的匯出都會變成對外的 Server Action。
 *
 * 誰能進:User.materialsRole 有值的人(預設每個人都是請購人),與管理者(等同物料管理)。每次現查資料庫,
 * 管理者調整權限要立刻生效。
 */
export async function loadMaterialsRole(session: SessionPayload): Promise<MaterialsRole | null> {
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { role: true, materialsRole: true } });
  return user ? effectiveMaterialsRole(user) : null;
}

/** 頁面用:沒登入去登入頁;不能用就送去 /no-access。 */
export async function requireMaterialsSession(): Promise<{ session: SessionPayload; role: MaterialsRole }> {
  const session = await requireSession();
  const role = await loadMaterialsRole(session);
  if (!role) redirect("/no-access");
  return { session, role };
}

/** Server Action 用:沒有權限丟 UserError。 */
export async function requireMaterialsActor(): Promise<{ session: SessionPayload; role: MaterialsRole }> {
  const session = await requireSession();
  const role = await loadMaterialsRole(session);
  if (!role) throw new UserError("權限不足:你沒有物料採購系統的使用權限");
  return { session, role };
}

/** 建立 / 修改料號與廠商:採購與物料管理。 */
export async function requireMasterDataEditor(): Promise<{ session: SessionPayload; role: MaterialsRole }> {
  const actor = await requireMaterialsActor();
  if (!canEditMasterData(actor.role)) throw new UserError("權限不足:只有採購與物料管理可以維護料號與廠商");
  return actor;
}

export type PartRow = {
  id: string;
  partNo: string;
  name: string;
  spec: string;
  category: string;
  unit: string;
  manufacturer: string;
  mpn: string;
  refPrice: number | null;
  currency: string;
  leadTimeDays: number | null;
  moq: number | null;
  defaultVendorId: string | null;
  defaultVendorName: string | null;
  active: boolean;
  note: string;
};

export async function loadParts(): Promise<PartRow[]> {
  const rows = await prisma.matPart.findMany({
    orderBy: { partKey: "asc" },
    include: { defaultVendor: { select: { name: true } } },
  });
  return rows.map((p) => ({
    id: p.id,
    partNo: p.partNo,
    name: p.name,
    spec: p.spec,
    category: p.category,
    unit: p.unit,
    manufacturer: p.manufacturer,
    mpn: p.mpn,
    refPrice: p.refPrice === null ? null : Number(p.refPrice),
    currency: p.currency,
    leadTimeDays: p.leadTimeDays,
    moq: p.moq,
    defaultVendorId: p.defaultVendorId,
    defaultVendorName: p.defaultVendor?.name ?? null,
    active: p.active,
    note: p.note,
  }));
}

export type VendorRow = {
  id: string;
  /** 畫面上的代號(自訂的,或 V0001)。 */
  code: string;
  /** 自訂的代號(沒有就是空字串),編輯表單用。 */
  customCode: string;
  name: string;
  taxId: string;
  contact: string;
  phone: string;
  email: string;
  address: string;
  paymentTerms: string;
  currency: string;
  active: boolean;
  note: string;
  partCount: number;
};

export async function loadVendors(): Promise<VendorRow[]> {
  const rows = await prisma.matVendor.findMany({
    orderBy: { number: "asc" },
    include: { _count: { select: { parts: true } } },
  });
  return rows.map((v) => ({
    id: v.id,
    code: vendorDisplayCode(v),
    customCode: v.code ?? "",
    name: v.name,
    taxId: v.taxId,
    contact: v.contact,
    phone: v.phone,
    email: v.email,
    address: v.address,
    paymentTerms: v.paymentTerms,
    currency: v.currency,
    active: v.active,
    note: v.note,
    partCount: v._count.parts,
  }));
}
