"use server";

import { resolveProxySign, withProxyNote } from "@/lib/proxySign";
import { blockDeleteWhenDelegating } from "@/shared/lib/delegationGuard";
import { revalidatePath } from "next/cache";
import type { GateStatus, GateDecision, UserRole } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { canManageStructure, requireStructureAccess } from "@/shared/lib/permissions";
import { assessGate, findGateBreaches, type GateBreach, type GatePhaseItem } from "@/lib/gateReview";
import { visibleItemIdsForBoard } from "@/lib/serverVisibility";
import { logAudit } from "@/shared/lib/activityLog";
import { UserError } from "@/shared/lib/userError";
import {
  notifyCriterionInvited,
  notifyCriterionSigned,
  notifyGateApprovalNeeded,
  notifyGateDecided,
  notifyGateSigned,
} from "@/shared/lib/approvalNotify";
import { MAX_CRITERION_APPROVERS, metFromDecisions } from "@/lib/gateCriterion";
import { isValidDueDate } from "@/lib/todoDeadline";
import { removeGateFiles } from "@/lib/gateFilesServer";
import { canLeadBoard, missingUnitBlockers, syncSigners, type SignerUnit } from "@/lib/gateSignersServer";
import { carryOverBlockers, traceBlockers } from "@/lib/traceability";
import { filterInAppRecipients, notifyEmailIfNeeded } from "@/shared/lib/notify";

export type GateAttachmentRow = { id: string; fileName: string; size: number; uploaderId: string | null; canDelete: boolean };

export type GateCriterionRow = {
  id: string;
  /** 負責把這一條做到的人、期限,與附給審核者看的文件。 */
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  attachments: GateAttachmentRow[];
  /** 能不能上傳文件(看得到看板、閘門還沒放行)。 */
  canUpload: boolean;
  /** 範本帶入的必要條件,不能刪。 */
  locked: boolean;
  text: string;
  required: boolean;
  met: boolean;
  itemId: string | null;
  itemName: string | null;
  /** 負責確認這一條的人(沒有 = 手動勾選)。有的話「達成」由他們表態決定。 */
  approvers: GateApproverRow[];
  /** 現在登入的人是不是這一條的確認人、而且閘門還沒放行(還能表態)。 */
  canSign: boolean;
};

export type GateApproverRow = {
  /** 依必簽單位帶入的(不能移除)。 */
  required?: boolean;
  userId: string;
  userName: string;
  decision: GateDecision | null;
  decidedAt: string | null;
  comment: string | null;
};

export type GateRow = {
  id: string;
  name: string;
  status: GateStatus;
  itemId: string | null;
  itemName: string | null;
  plannedDate: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  decisionNote: string | null;
  criteria: GateCriterionRow[];
  approvers: GateApproverRow[];
  /** 由哪個範本建立;有值的是制度化閘門(不能有條件放行、只有管理者能刪)。 */
  templateName: string | null;
  signerUnits: SignerUnit[];
  /** 掛在這一關的追溯表列數。 */
  traceCount: number;
  canDelete: boolean;
  /** Whether PASSED would be honest, and what is missing if not. */
  canPass: boolean;
  blockers: string[];
  /** 現在登入的人能不能改這個閘門的設定(名稱、階段、預計日、條件、簽核人):管理者與主管、這塊看板的 Team Leader / PMD、建立這個閘門的人。 */
  canEdit: boolean;
};

export type GateBoardView = {
  gates: GateRow[];
  /** Next phases already being worked while the gate in front of them is
   *  still open — see findGateBreaches. */
  breaches: GateBreach[];
};

export async function listGates(boardId: string): Promise<GateBoardView> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);

  const holdsLeadRole = await canLeadBoard(session, boardId);
  // 有必簽單位的閘門先把簽核人對齊現況,再讀。
  const unitsByGate = new Map<string, SignerUnit[]>();
  const institutional = await prisma.gate.findMany({ where: { boardId, templateName: { not: null } }, select: { id: true } });
  for (const g of institutional ?? []) unitsByGate.set(g.id, await syncSigners(g.id));
  const traceRows = (await prisma.traceRow.findMany({ where: { boardId, gateId: { not: null } } })) ?? [];
  const [gates, board] = await Promise.all([
    prisma.gate.findMany({
      where: { boardId },
      orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }],
      include: {
        criteria: {
          orderBy: { order: "asc" },
          include: {
            approvers: { include: { user: { select: { name: true } } }, orderBy: { id: "asc" } },
            attachments: { orderBy: { createdAt: "asc" } },
          },
        },
        approvers: { include: { user: { select: { name: true } } } },
        decidedBy: { select: { name: true } },
      },
    }),
    prisma.board.findUnique({
      where: { id: boardId },
      select: {
        progressColumnId: true,
        ganttStartColumnId: true,
        items: {
          where: { deletedAt: null },
          orderBy: { order: "asc" },
          select: {
            id: true,
            name: true,
            parentId: true,
            groupId: true,
            order: true,
            cellValues: { select: { columnId: true, value: true } },
          },
        },
      },
    }),
  ]);

  const items = board?.items ?? [];
  const ownerIds = [...new Set(gates.flatMap((g) => g.criteria.map((c) => c.ownerId)).filter((id): id is string => !!id))];
  const owners = ownerIds.length ? await prisma.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } }) : [];
  const ownerName = new Map(owners.map((u) => [u.id, u.name]));
  // 統計只算看得到的:一個私人工作項不該從閘門警告裡被推敲出來。
  const visibleIds = await visibleItemIdsForBoard(boardId, session);
  const itemNameById = new Map(items.filter((i) => visibleIds.has(i.id)).map((i) => [i.id, i.name]));

  const phaseItems: GatePhaseItem[] = items
    .filter((item) => visibleIds.has(item.id))
    .map((item) => {
      const progress = board?.progressColumnId
        ? item.cellValues.find((cv) => cv.columnId === board.progressColumnId)?.value
        : undefined;
      const start = board?.ganttStartColumnId
        ? item.cellValues.find((cv) => cv.columnId === board.ganttStartColumnId)?.value
        : undefined;
      return {
        id: item.id,
        name: item.name,
        parentId: item.parentId,
        groupId: item.groupId,
        order: item.order,
        progressPct: typeof progress === "number" ? progress : null,
        startDate: typeof start === "string" ? start : null,
      };
    });

  const breaches = findGateBreaches(
    gates.map((g) => ({ id: g.id, name: g.name, itemId: g.itemId, status: g.status })),
    phaseItems,
    new Date().toISOString().slice(0, 10)
  );

  return {
    breaches,
    gates: gates.map((gate) => {
      const readiness = assessGate(
        gate.criteria.map((c) => ({ required: c.required, met: c.met })),
        gate.approvers.map((a) => ({ decision: a.decision }))
      );
      const units = unitsByGate.get(gate.id) ?? [];
      const rows = traceRows.filter((r) => r.gateId === gate.id);
      const blockers = [
        ...readiness.blockers,
        ...missingUnitBlockers(units),
        ...traceBlockers(rows),
        ...(gate.templateName ? carryOverBlockers(gate.criteria) : []),
      ];
      return {
        templateName: gate.templateName ?? null,
        signerUnits: units,
        traceCount: rows.length,
        canDelete: canManageStructure(session.role) && (!gate.templateName || session.role === "ADMIN"),
        id: gate.id,
        name: gate.name,
        status: gate.status,
        itemId: gate.itemId,
        itemName: gate.itemId ? (itemNameById.get(gate.itemId) ?? null) : null,
        plannedDate: gate.plannedDate,
        decidedAt: gate.decidedAt?.toISOString() ?? null,
        decidedByName: gate.decidedBy?.name ?? null,
        decisionNote: gate.decisionNote,
        criteria: gate.criteria.map((c) => ({
          id: c.id,
          ownerId: c.ownerId,
          ownerName: c.ownerId ? (ownerName.get(c.ownerId) ?? "(已刪除的使用者)") : null,
          dueDate: c.dueDate,
          attachments: c.attachments.map((a) => ({
            id: a.id,
            fileName: a.fileName,
            size: a.size,
            uploaderId: a.uploaderId,
            canDelete: gate.status !== "PASSED" && gate.status !== "WAIVED" && (a.uploaderId === session.userId || canManageStructure(session.role)),
          })),
          canUpload: gate.status !== "PASSED" && gate.status !== "WAIVED",
          locked: c.locked,
          text: c.text,
          required: c.required,
          met: c.met,
          itemId: c.itemId,
          itemName: c.itemId ? (itemNameById.get(c.itemId) ?? null) : null,
          approvers: c.approvers.map((a) => ({
            userId: a.userId,
            userName: a.user.name,
            decision: a.decision,
            decidedAt: a.decidedAt?.toISOString() ?? null,
            comment: a.comment,
          })),
          canSign:
            gate.status !== "PASSED" && gate.status !== "WAIVED" && c.approvers.some((a) => a.userId === session.userId),
        })),
        approvers: gate.approvers.map((a) => ({
          required: a.required,
          userId: a.userId,
          userName: a.user.name,
          decision: a.decision,
          decidedAt: a.decidedAt?.toISOString() ?? null,
          comment: a.comment,
        })),
        canPass: blockers.length === 0,
        blockers,
        canEdit: holdsLeadRole || gate.createdById === session.userId,
      };
    }),
  };
}

async function gateBoardId(gateId: string): Promise<string | null> {
  const gate = await prisma.gate.findUnique({ where: { id: gateId }, select: { boardId: true } });
  return gate?.boardId ?? null;
}

/**
 * 能不能改閘門的設定(名稱、階段、預計日、出口條件、簽核人):管理者與主管,加上這塊看板的
 * Team Leader / PMD,以及建立這個閘門的人。放行、不通過、退回、送審、刪除閘門仍是管理者與主管的事。
 */
async function canEditGateSetup(session: { role: UserRole; userId: string }, boardId: string, createdById: string | null): Promise<boolean> {
  if (createdById && createdById === session.userId) return true;
  return canLeadBoard(session, boardId);
}

async function requireGateEditor(gateId: string) {
  const session = await requireSession();
  const gate = await prisma.gate.findUnique({ where: { id: gateId }, select: { boardId: true, createdById: true } });
  if (!gate) throw new UserError("找不到這個閘門");
  await requireBoardAccess(gate.boardId, session);
  if (!(await canEditGateSetup(session, gate.boardId, gate.createdById))) {
    throw new UserError("權限不足:只有管理者、主管、這塊看板的 Project Leader / PMD,或建立這個閘門的人可以修改閘門");
  }
  return { session, boardId: gate.boardId };
}

/** Setting a gate up is a structural act — it decides what the project has to
 *  clear. Signing one is not; that is the approver's own. */
async function requireGateOwner(gateId: string) {
  const session = await requireSession();
  const boardId = await gateBoardId(gateId);
  if (!boardId) throw new UserError("找不到這個閘門");
  await requireBoardAccess(boardId, session);
  requireStructureAccess(session.role);
  return { session, boardId };
}

export async function createGate(
  boardId: string,
  input: { name: string; itemId: string | null; plannedDate: string | null; templateId?: string | null }
): Promise<{ error?: string; id?: string }> {
  const session = await requireSession();
  await requireBoardAccess(boardId, session);
  requireStructureAccess(session.role);

  const template = input.templateId ? await prisma.gateTemplate.findUnique({ where: { id: input.templateId } }) : null;
  if (input.templateId && !template) return { error: "找不到這個範本,請重新整理" };
  const name = input.name.trim() || template?.name || "";
  if (!name) return { error: "請輸入閘門名稱" };

  const criteria = (template?.criteria ?? []) as { text: string; required: boolean }[];
  const gate = await prisma.gate.create({
    data: {
      boardId,
      name,
      itemId: input.itemId || null,
      plannedDate: input.plannedDate || null,
      createdById: session.userId,
      ...(template && {
        templateName: template.name,
        signerRoles: template.signerRoles,
        signerOrgNodeIds: template.signerOrgNodeIds,
        criteria: { create: criteria.map((c, order) => ({ text: c.text, required: c.required, locked: c.required, order })) },
      }),
    },
  });
  if (template) await syncSigners(gate.id);
  revalidatePath(`/boards/${boardId}`);
  return { id: gate.id };
}

export async function updateGate(
  gateId: string,
  input: { name: string; itemId: string | null; plannedDate: string | null }
): Promise<{ error?: string }> {
  const { boardId } = await requireGateEditor(gateId);
  const name = input.name.trim();
  if (!name) return { error: "請輸入閘門名稱" };

  await prisma.gate.update({
    where: { id: gateId },
    data: { name, itemId: input.itemId || null, plannedDate: input.plannedDate || null },
  });
  // 換了綁定的階段,分組角色可能是另一組人。
  await syncSigners(gateId);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

export async function deleteGate(gateId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const { session, boardId } = await requireGateOwner(gateId);
  const target = await prisma.gate.findUnique({ where: { id: gateId }, select: { name: true, templateName: true } });
  if (target?.templateName && session.role !== "ADMIN") return { error: "這是依範本建立的閘門,只有系統管理者可以刪除" };
  if (target?.templateName) await logAudit("GATE", session.userId, `刪除範本閘門「${target.name}」`, boardId);
  const files = await prisma.gateCriterionAttachment.findMany({ where: { criterion: { gateId } }, select: { url: true } });
  await prisma.gate.delete({ where: { id: gateId } });
  await removeGateFiles(files.map((x) => x.url));
  revalidatePath(`/boards/${boardId}`);
  return {};
}

export async function addCriterion(
  gateId: string,
  text: string,
  required: boolean,
  itemId: string | null
): Promise<{ error?: string }> {
  const { boardId } = await requireGateEditor(gateId);
  const trimmed = text.trim();
  if (!trimmed) return { error: "請輸入條件內容" };

  const count = await prisma.gateCriterion.count({ where: { gateId } });
  await prisma.gateCriterion.create({
    data: { gateId, text: trimmed, required, itemId: itemId || null, order: count },
  });
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/** 指定(或清掉)這一條的負責人:跟改條件同一個權限;換人時新負責人收到通知。 */
export async function setCriterionOwner(criterionId: string, ownerId: string | null): Promise<{ error?: string }> {
  const criterion = await prisma.gateCriterion.findUnique({ where: { id: criterionId }, select: { gateId: true, text: true, ownerId: true, gate: { select: { name: true, status: true } } } });
  if (!criterion) return { error: "找不到這個條件" };
  const { session, boardId } = await requireGateEditor(criterion.gateId);
  if (criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED") return { error: "這個閘門已經放行,條件不能再改。要重新審查請先退回待審。" };
  if (ownerId === criterion.ownerId) return {};
  const owner = ownerId ? await prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, suspendedAt: true } }) : null;
  if (ownerId && !owner) return { error: "找不到這個使用者" };
  if (owner?.suspendedAt) return { error: "這個帳號已停用,不能指定為負責人" };
  await prisma.gateCriterion.update({ where: { id: criterionId }, data: { ownerId, remindedStage: 0 } });
  await logAudit("GATE", session.userId, `閘門「${criterion.gate.name}」的條件「${criterion.text}」負責人改為 ${owner?.name ?? "(未指定)"}`, boardId);
  if (ownerId && ownerId !== session.userId) await notifyCriterionAssigned(ownerId, session.userId, session.name, boardId, criterion.gate.name, criterion.text);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/** 設定(或清掉)這一條的期限;改期限後提醒從頭算起。 */
export async function setCriterionDueDate(criterionId: string, dueDate: string | null): Promise<{ error?: string }> {
  if (dueDate !== null && !isValidDueDate(dueDate)) return { error: "期限的日期格式不正確" };
  const criterion = await prisma.gateCriterion.findUnique({ where: { id: criterionId }, select: { gateId: true, text: true, gate: { select: { name: true, status: true } } } });
  if (!criterion) return { error: "找不到這個條件" };
  const { session, boardId } = await requireGateEditor(criterion.gateId);
  if (criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED") return { error: "這個閘門已經放行,條件不能再改。要重新審查請先退回待審。" };
  await prisma.gateCriterion.update({ where: { id: criterionId }, data: { dueDate, remindedStage: 0 } });
  await logAudit("GATE", session.userId, `閘門「${criterion.gate.name}」的條件「${criterion.text}」期限改為 ${dueDate ?? "(未設定)"}`, boardId);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/** 被指定為出口條件負責人的通知(站內與 Email 照個人設定;停用帳號共用層會擋掉)。 */
async function notifyCriterionAssigned(userId: string, actorId: string, actorName: string, boardId: string, gateName: string, text: string) {
  try {
    const message = `${actorName} 指定你負責閘門「${gateName}」的出口條件「${text}」`;
    const link = `/boards/${boardId}?view=gates`;
    const [inApp] = await filterInAppRecipients(prisma, "ASSIGNED", [userId]);
    if (inApp) await prisma.notification.create({ data: { userId, actorId, type: "ASSIGNED", message, link } });
    await notifyEmailIfNeeded(userId, "ASSIGNED", message, link);
  } catch (err) {
    console.error("[gate] 通知負責人失敗", err);
  }
}

/**
 * Ticking a criterion is normal board work, not a structural change — the
 * person who finished the test report is the one who should be able to say so.
 */
export async function setCriterionMet(
  criterionId: string,
  met: boolean
): Promise<{ error?: string }> {
  const session = await requireSession();
  const criterion = await prisma.gateCriterion.findUnique({
    where: { id: criterionId },
    select: { gate: { select: { boardId: true, status: true } }, _count: { select: { approvers: true } } },
  });
  if (!criterion) return { error: "找不到這個條件" };
  await requireBoardAccess(criterion.gate.boardId, session);
  if (criterion._count.approvers > 0) return { error: "這一條有指定確認人,是否達成由他們表態決定,不能手動勾選。" };
  // A decided gate is a record of what was true at the time. Re-ticking its
  // boxes afterwards would quietly rewrite the basis of somebody's signature.
  if (criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED") {
    return { error: "這個閘門已經放行,條件不能再改。要重新審查請先退回待審。" };
  }

  await prisma.gateCriterion.update({ where: { id: criterionId }, data: { met } });
  revalidatePath(`/boards/${criterion.gate.boardId}`);
  return {};
}

/**
 * 指定(或更換)某一條出口條件的確認人,可以多位。新加的人會收到邀請通知;拿掉的人的表態一併清掉。
 * 這是設定閘門的結構性動作,跟新增條件同一個權限。確認人變了,「達成」就依新的名單重新判斷。
 */
export async function setCriterionApprovers(criterionId: string, userIds: string[]): Promise<{ error?: string }> {
  const session = await requireSession();
  const criterion = await prisma.gateCriterion.findUnique({
    where: { id: criterionId },
    select: {
      text: true,
      gate: { select: { name: true, boardId: true, status: true, createdById: true } },
      approvers: { select: { userId: true, decision: true } },
    },
  });
  if (!criterion) return { error: "找不到這個條件" };
  await requireBoardAccess(criterion.gate.boardId, session);
  if (!(await canEditGateSetup(session, criterion.gate.boardId, criterion.gate.createdById))) {
    throw new UserError("權限不足:只有管理者、主管、這塊看板的 Project Leader / PMD,或建立這個閘門的人可以修改閘門");
  }
  if (criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED") {
    return { error: "這個閘門已經放行,條件不能再改。要重新審查請先退回待審。" };
  }
  const wanted = [...new Set(userIds)];
  if (wanted.length > MAX_CRITERION_APPROVERS) return { error: `一條最多 ${MAX_CRITERION_APPROVERS} 位確認人` };
  if (wanted.length > 0) {
    const found = await prisma.user.count({ where: { id: { in: wanted } } });
    if (found !== wanted.length) return { error: "找不到其中的確認人" };
  }

  const existing = new Set(criterion.approvers.map((a) => a.userId));
  const added = wanted.filter((id) => !existing.has(id));
  const kept = criterion.approvers.filter((a) => wanted.includes(a.userId));
  const met = metFromDecisions([...kept.map((a) => a.decision), ...added.map(() => null)]);
  await prisma.$transaction([
    prisma.gateCriterionApprover.deleteMany({ where: { criterionId, userId: { notIn: wanted } } }),
    ...added.map((userId) => prisma.gateCriterionApprover.create({ data: { criterionId, userId } })),
    // 沒有確認人了就回到手動勾選(維持原本勾的狀態);有確認人就依表態重新判斷。
    ...(met === null ? [] : [prisma.gateCriterion.update({ where: { id: criterionId }, data: { met } })]),
  ]);
  await logAudit(
    "GATE",
    session.userId,
    `閘門「${criterion.gate.name}」的條件「${criterion.text}」指定確認人 ${wanted.length} 位`,
    criterion.gate.boardId
  );
  await notifyCriterionInvited(criterionId, session.userId, added);
  revalidatePath(`/boards/${criterion.gate.boardId}`);
  revalidatePath("/approvals");
  return {};
}

/**
 * 管理者可以代停用帳號的人簽(forUserId)。
 * 確認人對某一條出口條件表態(同意 / 不同意),可以寫備註;不同意一定要寫原因。
 * 只有被指定的人能表態,各簽各的;全部同意時這一條自動達成,有人不同意就是未達成。可以改。
 */
export async function signCriterion(
  criterionId: string,
  decision: GateDecision,
  comment: string,
  /** 管理者代停用帳號的確認人簽。 */
  forUserId?: string
): Promise<{ error?: string }> {
  const session = await requireSession();
  const resolved = await resolveProxySign(session, forUserId);
  if ("error" in resolved) return resolved;
  const signer = resolved.proxy?.userId ?? session.userId;
  const criterion = await prisma.gateCriterion.findUnique({
    where: { id: criterionId },
    select: { gate: { select: { boardId: true, status: true } } },
  });
  if (!criterion) return { error: "找不到這個條件" };
  await requireBoardAccess(criterion.gate.boardId, session);
  if (criterion.gate.status === "PASSED" || criterion.gate.status === "WAIVED") {
    return { error: "這個閘門已經放行,條件不能再改。要重新審查請先退回待審。" };
  }
  const mine = await prisma.gateCriterionApprover.findUnique({
    where: { criterionId_userId: { criterionId, userId: signer } },
  });
  if (!mine) return { error: resolved.proxy ? "原簽核人不是這一條的確認人" : "你不是這一條的確認人" };
  const typed = comment.trim();
  if (decision === "REJECTED" && !typed) return { error: "不同意要寫原因,負責的人才知道要補什麼" };
  if (typed.length > 2000) return { error: "備註太長了(上限 2000 字)" };
  const note = withProxyNote(typed, resolved.proxy);

  await prisma.$transaction(async (tx) => {
    await tx.gateCriterionApprover.update({
      where: { criterionId_userId: { criterionId, userId: signer } },
      data: { decision, decidedAt: new Date(), comment: note || null },
    });
    const all = await tx.gateCriterionApprover.findMany({ where: { criterionId }, select: { decision: true } });
    await tx.gateCriterion.update({
      where: { id: criterionId },
      data: { met: metFromDecisions(all.map((a) => a.decision)) === true },
    });
  });
  if (resolved.proxy) await logAudit("GATE", session.userId, `代停用帳號的 ${resolved.proxy.name} 確認出口條件(${decision === "APPROVED" ? "同意" : "不同意"})`, criterion.gate.boardId);
  await notifyCriterionSigned(criterionId, session.userId, decision === "APPROVED", note || null);
  revalidatePath(`/boards/${criterion.gate.boardId}`);
  revalidatePath("/approvals");
  return {};
}

export async function deleteCriterion(criterionId: string): Promise<{ error?: string }> {
  await blockDeleteWhenDelegating();
  const session = await requireSession();
  const criterion = await prisma.gateCriterion.findUnique({
    where: { id: criterionId },
    select: { gateId: true, locked: true, gate: { select: { boardId: true, createdById: true } } },
  });
  if (!criterion) return { error: "找不到這個條件" };
  await requireBoardAccess(criterion.gate.boardId, session);
  if (criterion.locked) return { error: "這是範本的必要條件,不能刪除" };
  if (!(await canEditGateSetup(session, criterion.gate.boardId, criterion.gate.createdById))) {
    throw new UserError("權限不足:只有管理者、主管、這塊看板的 Project Leader / PMD,或建立這個閘門的人可以修改閘門");
  }

  const files = await prisma.gateCriterionAttachment.findMany({ where: { criterionId }, select: { url: true } });
  await prisma.gateCriterion.delete({ where: { id: criterionId } });
  await removeGateFiles(files.map((x) => x.url));
  revalidatePath(`/boards/${criterion.gate.boardId}`);
  return {};
}

export async function setApprovers(gateId: string, userIds: string[]): Promise<{ error?: string }> {
  const { boardId } = await requireGateEditor(gateId);

  // Replacing the list keeps the decisions of anybody who stays on it — their
  // signature was about this gate, and re-typing the list is not a reason to
  // ask them again.
  const existing = await prisma.gateApprover.findMany({ where: { gateId }, select: { userId: true, required: true } });
  const keep = new Set(userIds);
  if (existing.some((a) => a.required && !keep.has(a.userId))) return { error: "必簽單位帶入的簽核人不能移除" };
  const removed = existing.filter((a) => !keep.has(a.userId)).map((a) => a.userId);
  const added = userIds.filter((id) => !existing.some((a) => a.userId === id));

  await prisma.$transaction([
    prisma.gateApprover.deleteMany({ where: { gateId, userId: { in: removed } } }),
    ...added.map((userId) => prisma.gateApprover.create({ data: { gateId, userId } })),
  ]);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/** 送審 — from DRAFT (or back from FAILED) into PENDING. */
export async function submitGate(gateId: string): Promise<{ error?: string }> {
  const { session, boardId } = await requireGateOwner(gateId);
  const missing = missingUnitBlockers(await syncSigners(gateId, { notify: false }));
  if (missing.length > 0) return { error: `${missing.join("、")}。請先在看板的分組角色或組織圖指定人員。` };
  const gate = await prisma.gate.findUnique({
    where: { id: gateId },
    select: { approvers: { select: { id: true } } },
  });
  if (!gate || gate.approvers.length === 0) return { error: "請先指定簽核人再送審" };

  await prisma.gate.update({
    where: { id: gateId },
    data: { status: "PENDING", decidedAt: null, decidedById: null, decisionNote: null },
  });
  await notifyGateApprovalNeeded(gateId, session.userId);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/** Sending a decided gate back for another look — the signatures are cleared,
 *  because they were about the state it was in. */
export async function reopenGate(gateId: string): Promise<{ error?: string }> {
  const { session, boardId } = await requireGateOwner(gateId);
  await prisma.$transaction([
    prisma.gateApprover.updateMany({
      where: { gateId },
      data: { decision: null, decidedAt: null, comment: null },
    }),
    prisma.gate.update({
      where: { id: gateId },
      data: { status: "PENDING", decidedAt: null, decidedById: null, decisionNote: null },
    }),
  ]);
  await syncSigners(gateId, { notify: false });
  await notifyGateApprovalNeeded(gateId, session.userId);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/**
 * One approver's own answer. Only the people on the list may sign, and each
 * signs for themselves — an admin cannot sign on somebody's behalf, because
 * the point of the record is who actually said yes.
 */
export async function signGate(
  gateId: string,
  decision: GateDecision,
  comment: string,
  /** 管理者代停用帳號的簽核人簽。 */
  forUserId?: string
): Promise<{ error?: string }> {
  const session = await requireSession();
  const resolved = await resolveProxySign(session, forUserId);
  if ("error" in resolved) return resolved;
  const signer = resolved.proxy?.userId ?? session.userId;
  const boardId = await gateBoardId(gateId);
  if (!boardId) return { error: "找不到這個閘門" };
  await syncSigners(gateId);

  const approver = await prisma.gateApprover.findUnique({
    where: { gateId_userId: { gateId, userId: signer } },
  });
  // 必簽單位的人不一定是看板成員,簽自己那一份不需要看板權限;垃圾桶裡的看板仍然不行。
  const unitSigner = !!approver?.required && !(await prisma.board.findUnique({ where: { id: boardId }, select: { deletedAt: true } }))?.deletedAt;
  if (!unitSigner) await requireBoardAccess(boardId, session);
  if (!approver) return { error: resolved.proxy ? "原簽核人不是這個閘門的簽核人" : "你不是這個閘門的簽核人" };

  const gate = await prisma.gate.findUnique({ where: { id: gateId }, select: { status: true } });
  if (gate?.status !== "PENDING") return { error: "這個閘門目前不在待審狀態" };

  const note = withProxyNote(comment.trim(), resolved.proxy);
  await prisma.gateApprover.update({
    where: { gateId_userId: { gateId, userId: signer } },
    data: { decision, decidedAt: new Date(), comment: note || null },
  });
  if (resolved.proxy) await logAudit("GATE", session.userId, `代停用帳號的 ${resolved.proxy.name} 簽核閘門(${decision === "APPROVED" ? "同意" : "不同意"})`, boardId);
  await notifyGateSigned(gateId, session.userId, decision === "APPROVED", note || null);
  revalidatePath(`/boards/${boardId}`);
  return {};
}

/**
 * The final call. PASSED is only offered when every required criterion is met
 * and every approver has approved; anything short of that is WAIVED — which
 * demands a reason — or FAILED.
 */
export async function decideGate(
  gateId: string,
  status: Extract<GateStatus, "PASSED" | "FAILED" | "WAIVED">,
  note: string
): Promise<{ error?: string }> {
  const { session, boardId } = await requireGateOwner(gateId);
  const units = await syncSigners(gateId);

  const gate = await prisma.gate.findUnique({
    where: { id: gateId },
    include: { criteria: true, approvers: true },
  });
  if (!gate) return { error: "找不到這個閘門" };

  const readiness = assessGate(
    gate.criteria.map((c) => ({ required: c.required, met: c.met })),
    gate.approvers.map((a) => ({ decision: a.decision }))
  );
  if (status === "WAIVED" && gate.templateName) {
    return { error: "依範本建立的閘門不能有條件放行:必要條件與必簽單位都要完成。" };
  }
  const trace = traceBlockers((await prisma.traceRow.findMany({ where: { gateId } })) ?? []);
  if (status !== "FAILED" && trace.length > 0) return { error: `還不能放行:${trace.join("、")}。` };
  const blockers = [...readiness.blockers, ...missingUnitBlockers(units), ...(gate.templateName ? carryOverBlockers(gate.criteria) : [])];
  if (status === "PASSED" && blockers.length > 0) {
    return { error: `還不能放行:${blockers.join("、")}。${gate.templateName ? "" : "若要照樣往下走,請選「有條件放行」並寫下理由。"}` };
  }
  const trimmedNote = note.trim();
  if (status === "WAIVED" && !trimmedNote) {
    return { error: "有條件放行必須寫下理由——這是之後唯一查得到當初為什麼放行的紀錄。" };
  }
  if (status === "FAILED" && !trimmedNote) {
    return { error: "不通過必須寫下原因,否則沒有人知道要補什麼。" };
  }

  await prisma.gate.update({
    where: { id: gateId },
    data: {
      status,
      decidedAt: new Date(),
      decidedById: session.userId,
      decisionNote: trimmedNote || null,
    },
  });
  await logAudit(
    "GATE",
    session.userId,
    `閘門「${gate.name}」${status === "PASSED" ? "放行" : status === "WAIVED" ? "有條件放行" : "不通過"}${trimmedNote ? `:${trimmedNote}` : ""}`,
    boardId
  );
  await notifyGateDecided(gateId, session.userId, status === "PASSED" ? "放行" : status === "WAIVED" ? "有條件放行" : "不通過", trimmedNote || null);
  revalidatePath(`/boards/${boardId}`);
  return {};
}
