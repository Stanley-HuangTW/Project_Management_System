import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { downloadHeaders } from "@/shared/lib/bomFiles";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { buildTraceWorkbook } from "@/lib/export/traceWorkbook";

/** 匯出看板的 DFM / DFR 追溯表(Excel);看得到看板才能匯出。 */
export async function GET(request: NextRequest) {
  const session = await requireSession();
  const boardId = request.nextUrl.searchParams.get("boardId") ?? "";
  try {
    await requireBoardAccess(boardId, session);
  } catch {
    return NextResponse.json({ error: "權限不足" }, { status: 403 });
  }
  const [board, rows] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, select: { name: true } }),
    prisma.traceRow.findMany({ where: { boardId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], include: { gate: { select: { name: true } } } }),
  ]);
  if (!board) return NextResponse.json({ error: "找不到看板" }, { status: 404 });
  const owners = await prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => (r.ownerId ? [r.ownerId] : [])) } }, select: { id: true, name: true } });
  const today = taipeiTodayIso();
  const bytes = await buildTraceWorkbook(
    board.name,
    today,
    rows.map((r) => ({
      requirement: r.requirement,
      failureMode: r.failureMode,
      countermeasure: r.countermeasure,
      verification: r.verification,
      acceptance: r.acceptance,
      owner: owners.find((u) => u.id === r.ownerId)?.name ?? "",
      gate: r.gate?.name ?? "",
      status: r.status,
    }))
  );
  const { contentType, disposition } = downloadHeaders(`${board.name}_DFM-DFR追溯表_${today}.xlsx`);
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": contentType, "Content-Disposition": disposition, "Cache-Control": "private, no-store" } });
}
