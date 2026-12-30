import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { requireSession } from "@/shared/lib/session";
import { TOUR_FILES, type ManualKind } from "@/shared/lib/manualServer";

/**
 * 使用導覽動畫(docs/*-tour.html,一個系統一份):一頁自給自足的 HTML,用示範資料演一遍最常用的操作,
 * 嵌在 /manual/tour 的 iframe 裡。要登入才拿得到(跟手冊一樣);內容只有虛構的示範資料。
 * 加上嚴格的內容安全政策:頁面只需要自己的行內樣式與指令碼,不連任何外部網址。
 */
export async function GET(request: NextRequest) {
  await requireSession();
  // ?kind=issues / expense / materials → 那個系統的導覽;沒帶就是專案管理系統的。
  const kind = request.nextUrl.searchParams.get("kind") ?? "pm";
  const file = TOUR_FILES[Object.hasOwn(TOUR_FILES, kind) ? (kind as ManualKind) : "pm"];
  let html: string;
  try {
    html = await readFile(file, "utf8");
  } catch {
    return NextResponse.json({ error: "找不到使用導覽" }, { status: 404 });
  }
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
    },
  });
}
