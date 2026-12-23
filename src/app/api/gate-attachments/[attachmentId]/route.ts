import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { requireBoardAccess } from "@/shared/lib/boardAccess";
import { downloadHeaders } from "@/shared/lib/bomFiles";
import { readGateFile } from "@/lib/gateFilesServer";

/** 下載閘門出口條件的附件:先查看板存取;PDF、圖片、純文字直接在瀏覽器開,其他一律下載。 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  const session = await requireSession();
  const { attachmentId } = await params;
  const attachment = await prisma.gateCriterionAttachment.findUnique({ where: { id: attachmentId }, select: { boardId: true, fileName: true, url: true, criterion: { select: { gateId: true } } } });
  if (!attachment) return NextResponse.json({ error: "找不到檔案" }, { status: 404 });
  try {
    // 必簽單位的簽核人不一定是看板成員,但要能看他要審的那一關的文件。
    const unitSigner = await prisma.gateApprover.findFirst({ where: { gateId: attachment.criterion.gateId, userId: session.userId, required: true }, select: { id: true } });
    if (!unitSigner) await requireBoardAccess(attachment.boardId, session);
  } catch {
    return NextResponse.json({ error: "權限不足" }, { status: 403 });
  }
  const bytes = await readGateFile(attachment.url);
  if (!bytes) return NextResponse.json({ error: "檔案不存在" }, { status: 404 });
  const { contentType, disposition } = downloadHeaders(attachment.fileName);
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": contentType, "Content-Disposition": disposition, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
  });
}
