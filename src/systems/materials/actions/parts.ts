"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { validatePart, type PartInput } from "@/systems/materials/lib/materials";
import { requireMasterDataEditor } from "@/systems/materials/lib/materialsServer";

/** 新增或修改一個料號(id = null 是新增)。料號不分大小寫不能重複;預設廠商要是存在的廠商。 */
export async function savePart(id: string | null, input: PartInput): Promise<{ id: string }> {
  const { session } = await requireMasterDataEditor();
  const checked = validatePart(input);
  if (!checked.ok) throw new UserError(checked.error);
  const v = checked.value;

  const clash = await prisma.matPart.findUnique({ where: { partKey: v.partKey }, select: { id: true, partNo: true } });
  if (clash && clash.id !== id) throw new UserError(`料號「${clash.partNo}」已經存在`);
  if (v.defaultVendorId) {
    const vendor = await prisma.matVendor.findUnique({ where: { id: v.defaultVendorId }, select: { id: true } });
    if (!vendor) throw new UserError("找不到這個廠商");
  }

  const data = {
    partNo: v.partNo,
    partKey: v.partKey,
    name: v.name,
    spec: v.spec,
    category: v.category,
    unit: v.unit,
    manufacturer: v.manufacturer,
    mpn: v.mpn,
    refPrice: v.refPrice,
    currency: v.currency,
    leadTimeDays: v.leadTimeDays,
    moq: v.moq,
    defaultVendorId: v.defaultVendorId,
    note: v.note,
    active: v.active,
  };
  let savedId: string;
  if (id) {
    const exists = await prisma.matPart.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new UserError("找不到這個料號(可能已被刪除)");
    await prisma.matPart.update({ where: { id }, data });
    savedId = id;
  } else {
    savedId = (await prisma.matPart.create({ data: { ...data, createdById: session.userId } })).id;
  }
  await logAudit("SETTINGS", session.userId, `物料採購:${id ? "修改" : "新增"}料號 ${v.partNo}(${v.name})`);
  revalidatePath("/materials/parts");
  return { id: savedId };
}

/** 停用 / 啟用料號。停用後新的備料申請選不到,舊資料照常顯示。 */
export async function setPartActive(id: string, active: boolean): Promise<void> {
  const { session } = await requireMasterDataEditor();
  const part = await prisma.matPart.findUnique({ where: { id }, select: { partNo: true } });
  if (!part) throw new UserError("找不到這個料號(可能已被刪除)");
  await prisma.matPart.update({ where: { id }, data: { active } });
  await logAudit("SETTINGS", session.userId, `物料採購:${active ? "啟用" : "停用"}料號 ${part.partNo}`);
  revalidatePath("/materials/parts");
}
