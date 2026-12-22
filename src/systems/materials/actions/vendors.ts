"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { validateVendor, type VendorInput } from "@/systems/materials/lib/materials";
import { requireMasterDataEditor } from "@/systems/materials/lib/materialsServer";

/** 新增或修改一個廠商(id = null 是新增)。名稱與自訂代號都不能重複。 */
export async function saveVendor(id: string | null, input: VendorInput): Promise<{ id: string }> {
  const { session } = await requireMasterDataEditor();
  const checked = validateVendor(input);
  if (!checked.ok) throw new UserError(checked.error);
  const v = checked.value;

  const sameName = await prisma.matVendor.findUnique({ where: { name: v.name }, select: { id: true } });
  if (sameName && sameName.id !== id) throw new UserError(`廠商「${v.name}」已經存在`);
  if (v.code) {
    const sameCode = await prisma.matVendor.findUnique({ where: { code: v.code }, select: { id: true } });
    if (sameCode && sameCode.id !== id) throw new UserError(`廠商代號「${v.code}」已經被使用`);
  }

  let savedId: string;
  if (id) {
    const exists = await prisma.matVendor.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new UserError("找不到這個廠商(可能已被刪除)");
    await prisma.matVendor.update({ where: { id }, data: v });
    savedId = id;
  } else {
    savedId = (await prisma.matVendor.create({ data: { ...v, createdById: session.userId } })).id;
  }
  await logAudit("SETTINGS", session.userId, `物料採購:${id ? "修改" : "新增"}廠商 ${v.name}`);
  revalidatePath("/materials/vendors");
  revalidatePath("/materials/parts");
  return { id: savedId };
}

/** 停用 / 啟用廠商。停用後新的選單看不到,舊資料照常顯示。 */
export async function setVendorActive(id: string, active: boolean): Promise<void> {
  const { session } = await requireMasterDataEditor();
  const vendor = await prisma.matVendor.findUnique({ where: { id }, select: { name: true } });
  if (!vendor) throw new UserError("找不到這個廠商(可能已被刪除)");
  await prisma.matVendor.update({ where: { id }, data: { active } });
  await logAudit("SETTINGS", session.userId, `物料採購:${active ? "啟用" : "停用"}廠商 ${vendor.name}`);
  revalidatePath("/materials/vendors");
  revalidatePath("/materials/parts");
}
