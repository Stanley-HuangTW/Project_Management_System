"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { actorNameOf, requestNo } from "@/systems/materials/lib/materials";
import { LINE_STATUS_LABELS, applyBuyerUpdate, type LinePatch, type LineStatus } from "@/systems/materials/lib/materialsFlow";
import { notifyMaterials } from "@/systems/materials/lib/materialsNotify";
import { requireMasterDataEditor } from "@/systems/materials/lib/materialsServer";
import { syncRequestStatus } from "@/systems/materials/lib/requestsServer";

function refresh(requestIds: Iterable<string>) {
  revalidatePath("/materials");
  revalidatePath("/materials/queue");
  for (const id of requestIds) revalidatePath(`/materials/${id}`);
}

async function loadLines(lineIds: string[]) {
  if (lineIds.length === 0) throw new UserError("請先選擇要處理的明細");
  const lines = await prisma.matRequestLine.findMany({ where: { id: { in: lineIds } }, include: { request: true } });
  if (lines.length !== new Set(lineIds).size) throw new UserError("有些明細找不到(可能已被刪除),請重新整理");
  if (lines.some((l) => l.request.status === "DRAFT")) throw new UserError("草稿還沒送出,不能處理");
  return lines;
}

/** 接單:把還沒人接的明細認領成自己的。已經有人接的跳過(要換人請物料管理指派)。 */
export async function claimLines(lineIds: string[]): Promise<{ claimed: number; skipped: number }> {
  const { session } = await requireMasterDataEditor();
  const lines = await loadLines(lineIds);
  const free = lines.filter((l) => !l.buyerId && l.status !== "CANCELED" && l.status !== "RECEIVED");
  if (free.length > 0) {
    await prisma.$transaction(async (tx) => {
      for (const l of free) {
        await tx.matRequestLine.update({ where: { id: l.id }, data: { buyerId: session.userId } });
        await tx.matEvent.create({ data: { requestId: l.requestId, lineId: l.id, kind: "ASSIGNED", actorId: session.userId, actorName: actorNameOf(session), text: `${session.name} 接單「${l.name}」` } });
      }
    });
    await notifyApplicants(free.map((l) => ({ requestId: l.requestId, applicantId: l.request.applicantId, number: l.request.number, title: l.request.title })), session.userId, (n) => `${session.name} 接了你的備料申請 ${n.no} 的 ${n.count} 筆明細`);
  }
  refresh(lines.map((l) => l.requestId));
  return { claimed: free.length, skipped: lines.length - free.length };
}

/** 指派(物料管理):把明細交給某位採購,已經有人接的也可以改派。 */
export async function assignLines(lineIds: string[], buyerId: string): Promise<void> {
  const { session, role } = await requireMasterDataEditor();
  if (role !== "MANAGER") throw new UserError("權限不足:只有物料管理可以指派採購");
  const buyer = await prisma.user.findFirst({
    where: { id: buyerId, suspendedAt: null, OR: [{ materialsRole: { in: ["BUYER", "MANAGER"] } }, { role: "ADMIN" }] },
    select: { id: true, name: true },
  });
  if (!buyer) throw new UserError("這個人不是採購或物料管理,或帳號已停用");
  const lines = await loadLines(lineIds);
  const open = lines.filter((l) => l.status !== "CANCELED" && l.status !== "RECEIVED");
  if (open.length === 0) throw new UserError("選到的明細都已結束,不用指派");
  await prisma.$transaction(async (tx) => {
    for (const l of open) {
      await tx.matRequestLine.update({ where: { id: l.id }, data: { buyerId } });
      await tx.matEvent.create({ data: { requestId: l.requestId, lineId: l.id, kind: "ASSIGNED", actorId: session.userId, actorName: actorNameOf(session), text: `${session.name} 把「${l.name}」指派給 ${buyer.name}` } });
    }
  });
  await notifyMaterials({ userIds: [buyer.id], actorId: session.userId, message: `${session.name} 指派了 ${open.length} 筆備料明細給你`, link: "/materials/queue" });
  await logAudit("SETTINGS", session.userId, `物料採購:指派 ${open.length} 筆備料明細給 ${buyer.name}`);
  refresh(open.map((l) => l.requestId));
}

type Applicant = { requestId: string; applicantId: string | null; number: number; title: string };

/** 同一張申請單的多筆變動併成一則通知給申請人。 */
async function notifyApplicants(items: Applicant[], actorId: string, text: (n: { no: string; count: number; title: string }) => string) {
  const byRequest = new Map<string, { applicantId: string | null; number: number; title: string; count: number }>();
  for (const it of items) {
    const cur = byRequest.get(it.requestId);
    if (cur) cur.count++;
    else byRequest.set(it.requestId, { applicantId: it.applicantId, number: it.number, title: it.title, count: 1 });
  }
  for (const [requestId, r] of byRequest) {
    if (!r.applicantId) continue;
    await notifyMaterials({ userIds: [r.applicantId], actorId, message: text({ no: requestNo(r.number), count: r.count, title: r.title }), link: `/materials/${requestId}` });
  }
}

/**
 * 採購更新備料狀態(可以一次選很多筆、套同一組資料):沒人接的自動變成自己的;別人接了的只有他本人與物料管理能改。
 * 每一筆各自檢查(能不能這樣改、必填資料),任何一筆不行整批都不動。
 */
export async function updateLines(lineIds: string[], to: LineStatus, patch: LinePatch): Promise<{ updated: number }> {
  const { session, role } = await requireMasterDataEditor();
  const lines = await loadLines(lineIds);
  const today = taipeiTodayIso();

  let vendorName = "";
  if (patch.vendorId) {
    const vendor = await prisma.matVendor.findUnique({ where: { id: patch.vendorId }, select: { name: true } });
    if (!vendor) throw new UserError("找不到這個廠商");
    vendorName = vendor.name;
  }

  const planned = lines.map((l) => {
    if (l.buyerId && l.buyerId !== session.userId && role !== "MANAGER") {
      throw new UserError(`「${l.name}」已經由別的採購接單,只有他本人或物料管理可以更新`);
    }
    const result = applyBuyerUpdate(
      {
        status: l.status,
        qty: Number(l.qty),
        vendorId: l.vendorId,
        vendorText: l.vendorText,
        poNo: l.poNo,
        orderedAt: l.orderedAt,
        etaDate: l.etaDate,
        receivedQty: Number(l.receivedQty),
        receivedAt: l.receivedAt,
        buyerNote: l.buyerNote,
      },
      to,
      patch,
      today
    );
    if (!result.ok) throw new UserError(`「${l.name}」:${result.error}`);
    return { line: l, next: result.value };
  });

  await prisma.$transaction(async (tx) => {
    for (const { line, next } of planned) {
      await tx.matRequestLine.update({
        where: { id: line.id },
        data: {
          status: next.status,
          buyerId: line.buyerId ?? session.userId,
          vendorId: next.vendorId,
          vendorText: next.vendorText,
          poNo: next.poNo,
          orderedAt: next.orderedAt,
          etaDate: next.etaDate,
          receivedQty: next.receivedQty,
          receivedAt: next.receivedAt,
          buyerNote: next.buyerNote,
        },
      });
      const bits = [
        patch.vendorId ? `廠商 ${vendorName}` : patch.vendorText ? `廠商 ${next.vendorText}` : null,
        next.poNo && next.poNo !== line.poNo ? `採購單 ${next.poNo}` : null,
        next.etaDate && next.etaDate !== line.etaDate ? `預計到貨 ${next.etaDate}` : null,
        next.status === "PARTIAL" || next.status === "RECEIVED" ? `已到 ${next.receivedQty}/${next.qty}` : null,
        next.buyerNote && next.buyerNote !== line.buyerNote ? next.buyerNote : null,
      ].filter(Boolean);
      const from = LINE_STATUS_LABELS[line.status];
      const toLabel = LINE_STATUS_LABELS[next.status];
      await tx.matEvent.create({
        data: {
          requestId: line.requestId,
          lineId: line.id,
          kind: "STATUS",
          fromStatus: line.status,
          toStatus: next.status,
          actorId: session.userId,
          actorName: actorNameOf(session),
          text: `「${line.name}」${from === toLabel ? `更新(${toLabel})` : `${from} → ${toLabel}`}${bits.length ? `:${bits.join(",")}` : ""}`,
        },
      });
    }
    for (const requestId of new Set(planned.map((p) => p.line.requestId))) await syncRequestStatus(tx, requestId);
  });

  await notifyApplicants(
    planned.map((p) => ({ requestId: p.line.requestId, applicantId: p.line.request.applicantId, number: p.line.request.number, title: p.line.request.title })),
    session.userId,
    (n) => `你的備料申請 ${n.no}「${n.title}」有 ${n.count} 筆更新為「${LINE_STATUS_LABELS[to]}」${to === "RETURNED" ? ",請補充資料" : ""}`
  );
  refresh(planned.map((p) => p.line.requestId));
  return { updated: planned.length };
}
