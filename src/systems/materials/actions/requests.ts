"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { actorNameOf, canEditMasterData, requestNo } from "@/systems/materials/lib/materials";
import {
  LINE_STATUS_LABELS,
  canRequesterCancelLine,
  validateLine,
  validateRequest,
  type CleanRequest,
  type RequestInput,
  type RequestLineInput,
} from "@/systems/materials/lib/materialsFlow";
import { buyerUserIds, notifyMaterials } from "@/systems/materials/lib/materialsNotify";
import { requireMaterialsActor } from "@/systems/materials/lib/materialsServer";
import { syncRequestStatus } from "@/systems/materials/lib/requestsServer";

async function actorOf() {
  const { session, role } = await requireMaterialsActor();
  return { session, role, isManager: role === "MANAGER" };
}

/** 申請人自己的單(物料管理可代為處理);回單的資料。 */
async function loadOwned(id: string, session: { userId: string }, isManager: boolean) {
  const req = await prisma.matRequest.findUnique({ where: { id }, include: { lines: { orderBy: { order: "asc" } } } });
  if (!req) throw new UserError("找不到這張申請單(可能已被刪除)");
  if (req.applicantId !== session.userId && !isManager) throw new UserError("權限不足:只有申請人本人可以修改這張申請單");
  return req;
}

/** 有連料號主檔的明細:品名、規格、單位沒填就用主檔的;主檔要存在而且還在啟用。 */
async function fillFromParts(lines: RequestLineInput[], keep: ReadonlySet<string> = new Set()): Promise<RequestLineInput[]> {
  const ids = [...new Set(lines.flatMap((l) => (l.partId ? [l.partId] : [])))];
  if (ids.length === 0) return lines;
  const parts = new Map((await prisma.matPart.findMany({ where: { id: { in: ids } } })).map((p) => [p.id, p]));
  return lines.map((l, i) => {
    if (!l.partId) return l;
    const p = parts.get(l.partId);
    if (!p) throw new UserError(`第 ${i + 1} 筆:找不到這個料號(可能已被刪除)`);
    if (!p.active && !keep.has(p.id)) throw new UserError(`第 ${i + 1} 筆:料號「${p.partNo}」已停用,請改選別的料號`);
    return { ...l, partNoText: p.partNo, name: l.name?.trim() ? l.name : p.name, spec: l.spec?.trim() ? l.spec : p.spec, unit: l.unit?.trim() ? l.unit : p.unit };
  });
}

async function checkBoardAndPhase(session: Parameters<typeof requireBoardAccess>[1], boardId: string | null, phaseId: string | null) {
  if (boardId) {
    await requireBoardAccess(boardId, session);
    if (phaseId) {
      const phase = await prisma.budgetPhase.findFirst({ where: { id: phaseId, boardId }, select: { id: true } });
      if (!phase) throw new UserError("找不到這個階段");
    }
  }
}

function lineData(l: CleanRequest["lines"][number], order: number) {
  return { order, partId: l.partId, partNoText: l.partId ? "" : l.partNoText, name: l.name, spec: l.spec, qty: l.qty, unit: l.unit, neededBy: l.neededBy, note: l.note, bomLineId: l.bomLineId };
}

/** 存成草稿(id = null 是新增)。草稿可以隨時改;送出之後整張單就不能再改內容(被退回的明細例外)。 */
export async function saveRequest(id: string | null, input: RequestInput): Promise<{ id: string }> {
  const { session, isManager } = await actorOf();
  const existing = id ? await loadOwned(id, session, isManager) : null;
  if (existing && existing.status !== "DRAFT") throw new UserError("這張申請單已經送出,不能再修改內容");

  const keep = new Set((existing?.lines ?? []).flatMap((l) => (l.partId ? [l.partId] : [])));
  const filled = { ...input, lines: await fillFromParts(input.lines, keep) };
  const checked = validateRequest(filled, { submit: false });
  if (!checked.ok) throw new UserError(checked.error);
  const v = checked.value;
  await checkBoardAndPhase(session, v.boardId, v.phaseId);

  const header = { title: v.title, purpose: v.purpose, boardId: v.boardId, phaseId: v.boardId ? v.phaseId : null, product: v.boardId ? v.product : "", neededBy: v.neededBy, urgent: v.urgent };
  const savedId = await prisma.$transaction(async (tx) => {
    let requestId: string;
    if (existing) {
      await tx.matRequest.update({ where: { id: existing.id }, data: header });
      await tx.matRequestLine.deleteMany({ where: { requestId: existing.id } });
      requestId = existing.id;
    } else {
      requestId = (await tx.matRequest.create({ data: { ...header, applicantId: session.userId } })).id;
    }
    if (v.lines.length > 0) await tx.matRequestLine.createMany({ data: v.lines.map((l, i) => ({ requestId, ...lineData(l, i) })) });
    return requestId;
  });
  revalidatePath("/materials");
  return { id: savedId };
}

/** 送出給採購:明細全部變「待處理」,通知採購與物料管理。 */
export async function submitRequest(id: string): Promise<void> {
  const { session, isManager } = await actorOf();
  const req = await loadOwned(id, session, isManager);
  if (req.status !== "DRAFT") throw new UserError("這張申請單已經送出了");

  const checked = validateRequest(
    {
      title: req.title,
      purpose: req.purpose,
      boardId: req.boardId,
      phaseId: req.phaseId,
      product: req.product,
      neededBy: req.neededBy,
      urgent: req.urgent,
      lines: req.lines.map((l) => ({ partId: l.partId, partNoText: l.partNoText, name: l.name, spec: l.spec, qty: Number(l.qty), unit: l.unit, neededBy: l.neededBy, note: l.note, bomLineId: l.bomLineId })),
    },
    { submit: true }
  );
  if (!checked.ok) throw new UserError(checked.error);
  if (req.boardId) await requireBoardAccess(req.boardId, session);

  await prisma.$transaction(async (tx) => {
    await tx.matRequest.update({ where: { id }, data: { submittedAt: new Date() } });
    await tx.matEvent.create({ data: { requestId: id, kind: "SUBMITTED", actorId: session.userId, actorName: actorNameOf(session), text: `送出備料申請(${req.lines.length} 筆${req.urgent ? ",急件" : ""})` } });
    await syncRequestStatus(tx, id);
  });
  await notifyMaterials({
    userIds: await buyerUserIds(),
    actorId: session.userId,
    message: `${session.name} 送出了備料申請 ${requestNo(req.number)}「${req.title}」(${req.lines.length} 筆${req.urgent ? ",急件" : ""}),等你接單`,
    link: `/materials/${id}`,
  });
  revalidatePath("/materials");
  revalidatePath("/materials/queue");
}

export async function deleteDraft(id: string): Promise<void> {
  await blockDeleteWhenDelegating();
  const { session, isManager } = await actorOf();
  const req = await loadOwned(id, session, isManager);
  if (req.status !== "DRAFT") throw new UserError("送出之後不能刪除,要取消請用「取消」");
  await prisma.matRequest.delete({ where: { id } });
  revalidatePath("/materials");
}

/** 申請人取消還沒下單的明細(已下單的要請採購處理)。 */
export async function cancelLines(requestId: string, lineIds: string[], reason: string): Promise<void> {
  const { session, isManager } = await actorOf();
  const req = await loadOwned(requestId, session, isManager);
  if (req.status === "DRAFT") throw new UserError("草稿請直接刪除或修改");
  const why = reason.replace(/\s+/g, " ").trim();
  if (!why) throw new UserError("取消要填原因");
  const targets = req.lines.filter((l) => lineIds.includes(l.id));
  if (targets.length === 0) throw new UserError("請先選擇要取消的明細");
  const blocked = targets.find((l) => !canRequesterCancelLine(l.status));
  if (blocked) throw new UserError(`「${blocked.name}」已經是「${LINE_STATUS_LABELS[blocked.status]}」,不能由申請人取消,請聯絡採購`);

  await prisma.$transaction(async (tx) => {
    for (const l of targets) {
      await tx.matRequestLine.update({ where: { id: l.id }, data: { status: "CANCELED", buyerNote: why } });
      await tx.matEvent.create({ data: { requestId, lineId: l.id, kind: "STATUS", fromStatus: l.status, toStatus: "CANCELED", actorId: session.userId, actorName: actorNameOf(session), text: `申請人取消「${l.name}」:${why}` } });
    }
    await syncRequestStatus(tx, requestId);
  });
  const buyers = [...new Set(targets.flatMap((l) => (l.buyerId ? [l.buyerId] : [])))];
  await notifyMaterials({ userIds: buyers, actorId: session.userId, message: `${session.name} 取消了備料申請 ${requestNo(req.number)} 的 ${targets.length} 筆明細:${why}`, link: `/materials/${requestId}` });
  await logAudit("SETTINGS", session.userId, `物料採購:取消備料申請 ${requestNo(req.number)} 的 ${targets.length} 筆明細`);
  revalidatePath("/materials");
  revalidatePath(`/materials/${requestId}`);
  revalidatePath("/materials/queue");
}

/** 被退回的明細:申請人補完資料再送回給採購(狀態回到「待處理」)。 */
export async function resubmitLine(lineId: string, input: RequestLineInput): Promise<void> {
  const { session, isManager } = await actorOf();
  const line = await prisma.matRequestLine.findUnique({ where: { id: lineId }, include: { request: true } });
  if (!line) throw new UserError("找不到這筆明細");
  if (line.request.applicantId !== session.userId && !isManager) throw new UserError("權限不足:只有申請人本人可以修改");
  if (line.status !== "RETURNED") throw new UserError("只有被退回的明細可以補資料後重新送出");

  const [filled] = await fillFromParts([input], new Set(line.partId ? [line.partId] : []));
  const checked = validateLine(filled, "這筆明細");
  if (!checked.ok) throw new UserError(checked.error);
  const v = checked.value;

  await prisma.$transaction(async (tx) => {
    await tx.matRequestLine.update({ where: { id: lineId }, data: { ...lineData(v, line.order), status: "PENDING", buyerNote: "" } });
    await tx.matEvent.create({ data: { requestId: line.requestId, lineId, kind: "STATUS", fromStatus: "RETURNED", toStatus: "PENDING", actorId: session.userId, actorName: actorNameOf(session), text: `申請人補充「${v.name}」後重新送出` } });
    await syncRequestStatus(tx, line.requestId);
  });
  await notifyMaterials({
    userIds: line.buyerId ? [line.buyerId] : await buyerUserIds(),
    actorId: session.userId,
    message: `${session.name} 補充了備料申請 ${requestNo(line.request.number)} 被退回的「${v.name}」,重新送出`,
    link: `/materials/${line.requestId}`,
  });
  revalidatePath("/materials");
  revalidatePath(`/materials/${line.requestId}`);
  revalidatePath("/materials/queue");
}

/** 在申請單的時間軸留一句話(申請人 ↔ 採購溝通用),對方會收到通知。 */
export async function addNote(requestId: string, text: string): Promise<void> {
  const { session, role } = await actorOf();
  const body = text.replace(/\r\n?/g, "\n").trim();
  if (!body) throw new UserError("請輸入內容");
  if (body.length > 1000) throw new UserError("內容太長了(最多 1000 個字)");
  const req = await prisma.matRequest.findUnique({ where: { id: requestId }, include: { lines: { select: { buyerId: true } } } });
  if (!req) throw new UserError("找不到這張申請單");
  const isApplicant = req.applicantId === session.userId;
  if (!isApplicant && !canEditMasterData(role)) throw new UserError("權限不足:只有申請人與採購可以留言");
  if (req.status === "DRAFT") throw new UserError("草稿還沒送出,不能留言");

  await prisma.matEvent.create({ data: { requestId, kind: "NOTE", actorId: session.userId, actorName: actorNameOf(session), text: body } });
  const to = isApplicant
    ? [...new Set(req.lines.flatMap((l) => (l.buyerId ? [l.buyerId] : [])))]
    : req.applicantId
      ? [req.applicantId]
      : [];
  await notifyMaterials({
    userIds: isApplicant && to.length === 0 ? await buyerUserIds() : to,
    actorId: session.userId,
    message: `${session.name} 在備料申請 ${requestNo(req.number)} 留言:${body.length > 40 ? `${body.slice(0, 40)}…` : body}`,
    link: `/materials/${requestId}`,
  });
  revalidatePath(`/materials/${requestId}`);
}

