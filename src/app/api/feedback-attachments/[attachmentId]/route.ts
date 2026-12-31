import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { downloadHeaders } from "@/shared/lib/bomFiles";
import { readFeedbackFile } from "@/shared/lib/feedbackFilesServer";

/** 下載使用者回報的附件:只有管理者。PDF、圖片、純文字直接在瀏覽器開,其他一律下載。 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ attachmentId: string }> }) {
  const session = await requireSession();
  if (session.role !== "ADMIN") return NextResponse.json({ error: "權限不足" }, { status: 403 });
  const { attachmentId } = await params;
  const attachment = await prisma.feedbackAttachment.findUnique({ where: { id: attachmentId }, select: { fileName: true, url: true } });
  const bytes = attachment && (await readFeedbackFile(attachment.url));
  if (!attachment || !bytes) return NextResponse.json({ error: "找不到檔案" }, { status: 404 });
  const { contentType, disposition } = downloadHeaders(attachment.fileName);
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": contentType, "Content-Disposition": disposition, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" },
  });
}
