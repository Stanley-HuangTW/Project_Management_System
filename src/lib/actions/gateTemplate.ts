"use server";

import { revalidatePath } from "next/cache";
import { GroupRole } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { logAudit } from "@/shared/lib/activityLog";
import { loadOrgNodes } from "@/shared/lib/orgNodesServer";

export type GateTemplateCriterion = { text: string; required: boolean };

export type GateTemplateRow = {
  id: string;
  name: string;
  description: string | null;
  criteria: GateTemplateCriterion[];
  signerRoles: GroupRole[];
  signerOrgNodeIds: string[];
};

/** 範本清單與可選的部門(新增閘門、系統設定都用)。 */
export async function listGateTemplates(): Promise<{ templates: GateTemplateRow[]; departments: { id: string; name: string; hasHead: boolean }[] }> {
  await requireSession();
  const [rows, nodes] = await Promise.all([prisma.gateTemplate.findMany({ orderBy: [{ order: "asc" }, { createdAt: "asc" }] }), loadOrgNodes()]);
  return {
    templates: rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      criteria: (t.criteria ?? []) as GateTemplateCriterion[],
      signerRoles: t.signerRoles,
      signerOrgNodeIds: t.signerOrgNodeIds,
    })),
    departments: nodes.map((n) => ({ id: n.id, name: n.name, hasHead: !!n.headId })),
  };
}

/** 新增或修改範本(只有系統管理者)。已經建立的閘門不受影響。 */
export async function saveGateTemplate(input: Omit<GateTemplateRow, "id"> & { id: string | null }): Promise<{ error?: string }> {
  const session = await requireSession();
  if (session.role !== "ADMIN") return { error: "只有系統管理者可以修改閘門範本" };
  const name = input.name.trim();
  if (!name) return { error: "請輸入範本名稱" };
  const criteria = input.criteria.map((c) => ({ text: c.text.trim(), required: !!c.required })).filter((c) => c.text);
  if (criteria.length === 0) return { error: "至少要有一條出口條件" };
  const data = {
    name,
    description: input.description?.trim() || null,
    criteria,
    signerRoles: [...new Set(input.signerRoles)].filter((r) => r in GroupRole),
    signerOrgNodeIds: [...new Set(input.signerOrgNodeIds)],
  };
  if (input.id) await prisma.gateTemplate.update({ where: { id: input.id }, data });
  else await prisma.gateTemplate.create({ data: { ...data, order: await prisma.gateTemplate.count() } });
  await logAudit("GATE", session.userId, `${input.id ? "修改" : "新增"}閘門範本「${name}」`);
  revalidatePath("/settings");
  return {};
}

export async function deleteGateTemplate(id: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const session = await requireSession();
  if (session.role !== "ADMIN") return { error: "只有系統管理者可以刪除閘門範本" };
  const gone = await prisma.gateTemplate.delete({ where: { id }, select: { name: true } });
  await logAudit("GATE", session.userId, `刪除閘門範本「${gone.name}」`);
  revalidatePath("/settings");
  return {};
}
