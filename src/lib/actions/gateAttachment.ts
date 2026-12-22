"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { canManageStructure } from "@/shared/lib/permissions";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { logAudit } from "@/shared/lib/activityLog";
import { MAX_BOM_FILE_SIZE } from "@/shared/lib/bomFiles";
import { removeGateFiles, writeGateFile } from "@/lib/gateFilesServer";

/**
 * 閘門出口條件的附件:看得到看板的人都能上傳(讓審核者查閱);刪除限上傳的人、管理者與主管。
 * 閘門放行之後附件固定下來(那是放行的依據)。下載走 /api/gate-attachments/<id>。
 */

/** 一條條件最多幾個檔案。 */
const MAX_FILES_PER_CRITERION = 20;
const LOCKED = "這個閘門已經放行,附件不能再改。要重新審查請先退回待審。";

async function criterionOf(criterionId: string) {
  const session = await requireSession();
  const criterion = await prisma.gateCriterion.findUnique({
    where: { id: criterionId },
    select: { text: true, gate: { select: { name: true, boardId: true, status: true } } },
  });
  if (!criterion) return null;
  await requireBoardAccess(criterion.gate.boardId, session);
  return { session, criterion, boardId: criterion.gate.boardId, locked: criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED" };
}

export async function uploadCriterionFile(criterionId: string, formData: FormData): Promise<{ error?: string }> {
  const found = await criterionOf(criterionId);
  if (!found) return { error: "找不到這個條件" };
  if (found.locked) return { error: LOCKED };
  const file = formData.get("file");
  if (!(file instanceof File) || !file.name) return { error: "請選擇檔案" };
  if (file.size === 0) return { error: "這個檔案是空的" };
  if (file.size > MAX_BOM_FILE_SIZE) return { error: `檔案太大了(上限 ${MAX_BOM_FILE_SIZE / 1024 / 1024} MB)` };
  if ((await prisma.gateCriterionAttachment.count({ where: { criterionId } })) >= MAX_FILES_PER_CRITERION) {
    return { error: `這一條的檔案太多了(最多 ${MAX_FILES_PER_CRITERION} 個)` };
  }

  const saved = await writeGateFile(found.boardId, file);
  await prisma.gateCriterionAttachment.create({
    data: { criterionId, boardId: found.boardId, fileName: saved.fileName, url: saved.url, size: saved.size, uploaderId: found.session.userId },
  });
  await logAudit("GATE", found.session.userId, `閘門「${found.criterion.gate.name}」的條件「${found.criterion.text}」上傳文件「${saved.fileName}」`, found.boardId);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}

export async function deleteCriterionFile(attachmentId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const attachment = await prisma.gateCriterionAttachment.findUnique({ where: { id: attachmentId } });
  if (!attachment) return { error: "找不到這個檔案(可能已經被刪除)" };
  const found = await criterionOf(attachment.criterionId);
  if (!found) return { error: "找不到這個條件" };
  if (found.locked) return { error: LOCKED };
  if (attachment.uploaderId !== found.session.userId && !canManageStructure(found.session.role)) {
    return { error: "只有上傳的人、主管與管理者可以刪除這個檔案" };
  }
  await prisma.gateCriterionAttachment.delete({ where: { id: attachmentId } });
  await removeGateFiles([attachment.url]);
  await logAudit("GATE", found.session.userId, `閘門「${found.criterion.gate.name}」的條件「${found.criterion.text}」刪除文件「${attachment.fileName}」`, found.boardId);
  revalidatePath(`/boards/${found.boardId}`);
  return {};
}
