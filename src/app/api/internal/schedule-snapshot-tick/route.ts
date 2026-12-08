import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/prisma";
import { takeAllScheduleSnapshots, taipeiToday } from "@/lib/scheduleSnapshotServer";

/**
 * 每日時程快照的排程心跳。
 *
 * 跟 backup-tick 同一套架構:server.js 的 primary process 每五分鐘打一次這裡,帶著內部密鑰;
 * 這支自己判斷「台北時間是不是已經過了 23:50、今天跑過了沒」。台灣沒有日光節約時間,固定 UTC+8。
 */
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

export async function POST(request: Request) {
  const key = request.headers.get("x-internal-key");
  if (!key || key !== process.env.INTERNAL_CRON_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date(Date.now() + TAIPEI_OFFSET_MS);
  if (now.getUTCHours() < 23 || (now.getUTCHours() === 23 && now.getUTCMinutes() < 50)) {
    return NextResponse.json({ ran: false, reason: "還沒到 23:50" });
  }
  const today = taipeiToday();
  // 全新的資料庫沒有設定那一列:先確保有,下面的條件式更新才抓得到。
  await prisma.systemSettings.upsert({ where: { id: "global" }, create: { id: "global" }, update: {} });
  const settings = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { scheduleSnapshotLastRunDate: true } });
  if (settings?.scheduleSnapshotLastRunDate === today) {
    return NextResponse.json({ ran: false, reason: "今天已經跑過了" });
  }
  // 條件式 updateMany 當原子鎖:搶輸的代表已經有另一次請求把今天標成跑過了。
  const claimed = await prisma.systemSettings.updateMany({
    where: { id: "global", OR: [{ scheduleSnapshotLastRunDate: null }, { scheduleSnapshotLastRunDate: { not: today } }] },
    data: { scheduleSnapshotLastRunDate: today },
  });
  if (claimed.count === 0) {
    return NextResponse.json({ ran: false, reason: "今天已經跑過了" });
  }
  return NextResponse.json({ ran: true, ...(await takeAllScheduleSnapshots()) });
}

/** 給人在瀏覽器確認端點活著,不需要密鑰。 */
export async function GET() {
  return NextResponse.json({
    name: "每日時程快照排程心跳",
    usage: "由 server.js 每 5 分鐘 POST 一次,帶 x-internal-key header",
    note: "自己判斷時間到了沒、今天做過沒,不是每次被打就一定動作。",
  });
}
