"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { vendorDisplayCode } from "@/systems/materials/lib/materials";
import { parsePartGrid, planPartImport, updateDataOf, type ImportMode, type ImportPlan, type ImportRowError, type ParsedPartSheet, type VendorRef } from "@/systems/materials/lib/partImport";
import { buildErrorReport, buildPartTemplate, readPartGrid } from "@/systems/materials/lib/partImportServer";
import { requireMasterDataEditor } from "@/systems/materials/lib/materialsServer";

export type PartImportPreview = {
  fileName: string;
  total: number;
  create: number;
  update: number;
  skip: number;
  error: number;
  /** 有問題的列(最多回 200 筆給畫面看;全部都在 errorReportBase64 裡)。 */
  errors: ImportRowError[];
  /** 每種動作各取前幾筆,讓人先看一眼對不對。 */
  samples: { rowNo: number; partNo: string; name: string; action: "create" | "update" | "skip" }[];
  ignoredColumns: string[];
  /** 錯誤明細 xlsx(base64);沒有錯誤時是 null。 */
  errorReportBase64: string | null;
};

type Loaded = { sheet: ParsedPartSheet; plan: ImportPlan; fileName: string };

function modeOf(formData: FormData): ImportMode {
  return formData.get("mode") === "update" ? "update" : "skip";
}

/** 讀上傳的檔案、解析、規劃。預覽與確認匯入都走這裡:確認時一律重新解析,不信畫面傳回來的預覽。 */
async function load(formData: FormData): Promise<Loaded> {
  const file = formData.get("file");
  if (!(file instanceof File) || !file.name) throw new UserError("請選擇檔案");
  if (!/\.xlsx$/i.test(file.name)) throw new UserError("請選擇 Excel 檔(.xlsx)");
  const read = await readPartGrid(new Uint8Array(await file.arrayBuffer()));
  if ("error" in read) throw new UserError(read.error);

  const vendorRows = await prisma.matVendor.findMany({ select: { id: true, name: true, code: true, number: true, active: true } });
  const vendors: VendorRef[] = vendorRows.map((v) => ({ id: v.id, name: v.name, code: vendorDisplayCode(v), active: v.active }));
  const sheet = parsePartGrid(read.grid, vendors);
  if (sheet.fatal) throw new UserError(sheet.fatal);

  const existingRows = await prisma.matPart.findMany({
    where: { partKey: { in: sheet.rows.map((r) => r.part.partKey) } },
    select: { id: true, partKey: true },
  });
  const plan = planPartImport(sheet.rows, new Map(existingRows.map((p) => [p.partKey, { id: p.id }])), modeOf(formData));
  return { sheet, plan, fileName: file.name };
}

/** 預覽:不寫入任何東西。 */
export async function previewPartImport(formData: FormData): Promise<PartImportPreview> {
  await requireMasterDataEditor();
  const { sheet, plan, fileName } = await load(formData);
  const sample = (rows: { rowNo: number; part: { partNo: string; name: string } }[], action: "create" | "update" | "skip") =>
    rows.slice(0, 8).map((r) => ({ rowNo: r.rowNo, partNo: r.part.partNo, name: r.part.name, action }));
  return {
    fileName,
    total: sheet.rows.length + sheet.errors.length,
    create: plan.creates.length,
    update: plan.updates.length,
    skip: plan.skipped.length,
    error: sheet.errors.length,
    errors: sheet.errors.slice(0, 200),
    samples: [...sample(plan.creates, "create"), ...sample(plan.updates.map((u) => u.row), "update"), ...sample(plan.skipped, "skip")],
    ignoredColumns: sheet.ignoredColumns,
    errorReportBase64: sheet.errors.length > 0 ? (await buildErrorReport(sheet.errors)).toString("base64") : null,
  };
}

/** 確認匯入:有錯的列不寫入、其餘照匯,整批在同一個 transaction(中途失敗就全部不寫)。 */
export async function commitPartImport(formData: FormData): Promise<{ created: number; updated: number; skipped: number; errors: number }> {
  const { session } = await requireMasterDataEditor();
  const { sheet, plan } = await load(formData);
  if (plan.creates.length === 0 && plan.updates.length === 0) throw new UserError("沒有可以匯入的資料(新增與更新都是 0 筆)");
  try {
    await prisma.$transaction(
      async (tx) => {
        if (plan.creates.length > 0) {
          await tx.matPart.createMany({
            data: plan.creates.map((r) => ({
              partNo: r.part.partNo,
              partKey: r.part.partKey,
              name: r.part.name,
              spec: r.part.spec,
              category: r.part.category,
              unit: r.part.unit,
              manufacturer: r.part.manufacturer,
              mpn: r.part.mpn,
              refPrice: r.part.refPrice,
              currency: r.part.currency,
              leadTimeDays: r.part.leadTimeDays,
              moq: r.part.moq,
              defaultVendorId: r.part.defaultVendorId,
              note: r.part.note,
              active: r.part.active,
              createdById: session.userId,
            })),
          });
        }
        for (const u of plan.updates) {
          await tx.matPart.update({ where: { id: u.existingId }, data: updateDataOf(u.row) });
        }
      },
      { timeout: 60_000 }
    );
  } catch (err) {
    // 預覽之後、確認之前,別人剛好新增了同一個料號。
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new UserError("匯入期間有人新增了相同的料號,請重新預覽再匯入");
    throw err;
  }
  await logAudit(
    "SETTINGS",
    session.userId,
    `物料採購:Excel 匯入料號,新增 ${plan.creates.length} 筆、更新 ${plan.updates.length} 筆、略過 ${plan.skipped.length} 筆、錯誤 ${sheet.errors.length} 筆`
  );
  revalidatePath("/materials/parts");
  return { created: plan.creates.length, updated: plan.updates.length, skipped: plan.skipped.length, errors: sheet.errors.length };
}

/** 匯入範本(xlsx,base64)。 */
export async function downloadPartTemplate(): Promise<string> {
  await requireMasterDataEditor();
  return (await buildPartTemplate()).toString("base64");
}
