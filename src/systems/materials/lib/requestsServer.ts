import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/lib/prisma";
import type { SessionPayload } from "@/shared/lib/jwt";
import { accessibleBoardWhere, canAccessBoard } from "@/shared/lib/boardAccess";
import type { MaterialsRole } from "@/shared/lib/userSystemRoles";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { canEditMasterData, requestNo } from "@/systems/materials/lib/materials";
import { deriveRequestStatus, progressOf, timeliness, type LineStatus, type Progress, type RequestStatus } from "@/systems/materials/lib/materialsFlow";

/** 申請單的狀態要跟明細一致:每次明細有變動就重算並寫回(在同一個 transaction 裡呼叫)。 */
export async function syncRequestStatus(tx: Prisma.TransactionClient, requestId: string): Promise<RequestStatus> {
  const req = await tx.matRequest.findUnique({ where: { id: requestId }, select: { submittedAt: true, lines: { select: { status: true } } } });
  if (!req) return "DRAFT";
  const status = deriveRequestStatus(req.submittedAt !== null, req.lines);
  await tx.matRequest.update({ where: { id: requestId }, data: { status } });
  return status;
}

export type RequestListRow = {
  id: string;
  number: string;
  title: string;
  status: RequestStatus;
  urgent: boolean;
  applicantName: string;
  boardName: string | null;
  neededBy: string | null;
  submittedAt: string | null;
  createdAt: string;
  progress: Progress;
  overdue: boolean;
  /** 被退回、等申請人補資料的筆數。 */
  returned: number;
};

export type RequestScope = "mine" | "board" | "all";

/** 申請單清單:mine = 我自己的(含草稿);board = 我能進的專案裡別人送出的;all = 全部送出的(採購與物料管理)。 */
export async function loadRequestList(session: SessionPayload, role: MaterialsRole, scope: RequestScope): Promise<RequestListRow[]> {
  const where: Prisma.MatRequestWhereInput =
    scope === "mine"
      ? { applicantId: session.userId }
      : scope === "board"
        ? { status: { not: "DRAFT" }, applicantId: { not: session.userId }, board: accessibleBoardWhere(session) }
        : canEditMasterData(role)
          ? { status: { not: "DRAFT" } }
          : { id: "__none__" };
  const rows = await prisma.matRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
    include: {
      applicant: { select: { name: true } },
      board: { select: { name: true } },
      lines: { select: { status: true, neededBy: true, etaDate: true } },
    },
  });
  const today = taipeiTodayIso();
  return rows.map((r) => ({
    id: r.id,
    number: requestNo(r.number),
    title: r.title,
    status: r.status,
    urgent: r.urgent,
    applicantName: r.applicant?.name ?? "(已刪除的使用者)",
    boardName: r.board?.name ?? null,
    neededBy: r.neededBy,
    submittedAt: r.submittedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    progress: progressOf(r.lines),
    overdue: r.lines.some((l) => timeliness(l, today).overdue),
    returned: r.lines.filter((l) => l.status === "RETURNED").length,
  }));
}

export type LineDto = {
  id: string;
  order: number;
  partId: string | null;
  partNo: string;
  name: string;
  spec: string;
  qty: number;
  unit: string;
  neededBy: string | null;
  note: string;
  bomLineId: string | null;
  status: LineStatus;
  buyerId: string | null;
  buyerName: string | null;
  vendorId: string | null;
  vendorName: string;
  poNo: string;
  orderedAt: string | null;
  etaDate: string | null;
  receivedQty: number;
  receivedAt: string | null;
  buyerNote: string;
};

export type EventDto = {
  id: string;
  kind: string;
  lineId: string | null;
  fromStatus: LineStatus | null;
  toStatus: LineStatus | null;
  actorName: string;
  text: string;
  createdAt: string;
};

export type RequestDetail = {
  id: string;
  number: string;
  title: string;
  purpose: string;
  status: RequestStatus;
  urgent: boolean;
  applicantId: string | null;
  applicantName: string;
  boardId: string | null;
  boardName: string | null;
  phaseId: string | null;
  product: string;
  neededBy: string | null;
  submittedAt: string | null;
  createdAt: string;
  lines: LineDto[];
  events: EventDto[];
};

/** 這個人能不能看這張申請單:申請人自己;採購與物料管理(送出後);能進那個專案的人(送出後)。 */
export async function canViewRequest(session: SessionPayload, role: MaterialsRole, req: { applicantId: string | null; status: RequestStatus; boardId: string | null }): Promise<boolean> {
  if (req.applicantId === session.userId) return true;
  if (req.status === "DRAFT") return false;
  if (canEditMasterData(role)) return true;
  return req.boardId ? canAccessBoard(session, req.boardId) : false;
}

export function lineLabel(l: { partNoText: string; name: string; part: { partNo: string } | null }): string {
  return `${l.part?.partNo || l.partNoText || ""} ${l.name}`.trim();
}

/** 申請單詳細:已確認看得到才呼叫(沒權限回 null,畫面當成找不到)。 */
export async function loadRequestDetail(session: SessionPayload, role: MaterialsRole, id: string): Promise<RequestDetail | null> {
  const r = await prisma.matRequest.findUnique({
    where: { id },
    include: {
      applicant: { select: { name: true } },
      board: { select: { name: true } },
      lines: { orderBy: { order: "asc" }, include: { part: { select: { partNo: true } }, buyer: { select: { name: true } }, vendor: { select: { name: true } } } },
      events: { orderBy: { createdAt: "desc" }, take: 200 },
    },
  });
  if (!r || !(await canViewRequest(session, role, r))) return null;
  return {
    id: r.id,
    number: requestNo(r.number),
    title: r.title,
    purpose: r.purpose,
    status: r.status,
    urgent: r.urgent,
    applicantId: r.applicantId,
    applicantName: r.applicant?.name ?? "(已刪除的使用者)",
    boardId: r.boardId,
    boardName: r.board?.name ?? null,
    phaseId: r.phaseId,
    product: r.product,
    neededBy: r.neededBy,
    submittedAt: r.submittedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    lines: r.lines.map((l) => ({
      id: l.id,
      order: l.order,
      partId: l.partId,
      partNo: l.part?.partNo ?? l.partNoText,
      name: l.name,
      spec: l.spec,
      qty: Number(l.qty),
      unit: l.unit,
      neededBy: l.neededBy,
      note: l.note,
      bomLineId: l.bomLineId,
      status: l.status,
      buyerId: l.buyerId,
      buyerName: l.buyer?.name ?? null,
      vendorId: l.vendorId,
      vendorName: l.vendor?.name ?? l.vendorText,
      poNo: l.poNo,
      orderedAt: l.orderedAt,
      etaDate: l.etaDate,
      receivedQty: Number(l.receivedQty),
      receivedAt: l.receivedAt,
      buyerNote: l.buyerNote,
    })),
    events: r.events.map((e) => ({
      id: e.id,
      kind: e.kind,
      lineId: e.lineId,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      actorName: e.actorName,
      text: e.text,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export type QueueRow = {
  id: string;
  requestId: string;
  requestNo: string;
  requestTitle: string;
  urgent: boolean;
  applicantName: string;
  boardName: string | null;
  partNo: string;
  name: string;
  spec: string;
  qty: number;
  unit: string;
  neededBy: string | null;
  status: LineStatus;
  buyerId: string | null;
  buyerName: string | null;
  vendorId: string | null;
  vendorName: string;
  poNo: string;
  etaDate: string | null;
  receivedQty: number;
  buyerNote: string;
  overdue: boolean;
  late: boolean;
};

/** 採購佇列:送出之後的每一筆明細。預設只載還沒結束的(已到貨 / 取消的另外勾「含已結束」才載,最近 500 筆)。 */
export async function loadQueue(includeClosed: boolean): Promise<QueueRow[]> {
  const rows = await prisma.matRequestLine.findMany({
    where: { request: { status: { not: "DRAFT" } }, ...(includeClosed ? {} : { status: { notIn: ["RECEIVED", "CANCELED"] } }) },
    orderBy: [{ request: { urgent: "desc" } }, { neededBy: { sort: "asc", nulls: "last" } }, { request: { number: "asc" } }, { order: "asc" }],
    take: includeClosed ? 1500 : 1000,
    include: {
      part: { select: { partNo: true } },
      buyer: { select: { name: true } },
      vendor: { select: { name: true } },
      request: { select: { id: true, number: true, title: true, urgent: true, applicant: { select: { name: true } }, board: { select: { name: true } } } },
    },
  });
  const today = taipeiTodayIso();
  return rows.map((l) => {
    const t = timeliness(l, today);
    return {
      id: l.id,
      requestId: l.request.id,
      requestNo: requestNo(l.request.number),
      requestTitle: l.request.title,
      urgent: l.request.urgent,
      applicantName: l.request.applicant?.name ?? "(已刪除的使用者)",
      boardName: l.request.board?.name ?? null,
      partNo: l.part?.partNo ?? l.partNoText,
      name: l.name,
      spec: l.spec,
      qty: Number(l.qty),
      unit: l.unit,
      neededBy: l.neededBy,
      status: l.status,
      buyerId: l.buyerId,
      buyerName: l.buyer?.name ?? null,
      vendorId: l.vendorId,
      vendorName: l.vendor?.name ?? l.vendorText,
      poNo: l.poNo,
      etaDate: l.etaDate,
      receivedQty: Number(l.receivedQty),
      buyerNote: l.buyerNote,
      overdue: t.overdue,
      late: t.late,
    };
  });
}

/** 側邊欄的小紅點:採購看「還沒人接的待處理」,請購人看「被退回、等我補資料」。 */
export async function countMaterialsBadge(session: SessionPayload, role: MaterialsRole): Promise<number> {
  if (canEditMasterData(role)) {
    return prisma.matRequestLine.count({ where: { status: "PENDING", buyerId: null, request: { status: { not: "DRAFT" } } } });
  }
  return prisma.matRequestLine.count({ where: { status: "RETURNED", request: { applicantId: session.userId } } });
}

export type PickerOptions = {
  boards: { id: string; name: string }[];
  parts: { id: string; partNo: string; name: string; spec: string; unit: string }[];
};

/** 新增 / 修改申請單要用的選單:我能進的專案、啟用中的料號。 */
export async function loadPickerOptions(session: SessionPayload): Promise<PickerOptions> {
  const [boards, parts] = await Promise.all([
    prisma.board.findMany({ where: accessibleBoardWhere(session), select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.matPart.findMany({ where: { active: true }, select: { id: true, partNo: true, name: true, spec: true, unit: true }, orderBy: { partKey: "asc" } }),
  ]);
  return { boards, parts };
}

/** 採購與物料管理(可被指派的人)。 */
export async function loadBuyers(): Promise<{ id: string; name: string }[]> {
  return prisma.user.findMany({
    where: { suspendedAt: null, OR: [{ materialsRole: { in: ["BUYER", "MANAGER"] } }, { role: "ADMIN" }] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}
