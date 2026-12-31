import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/prisma";
import { getSystemSettings } from "@/shared/actions/systemSettings";
import { taipeiDateTime } from "@/shared/lib/taipeiDateTime";
import { archiveUnitOf, dueOccurrence } from "@/lib/archiveSchedule";
import { runArchiveBackup } from "@/lib/dbBackup";

/**
 * 定期封存備份的排程心跳,跟 backup-tick 同一套架構(server.js 每五分鐘打一次)。
 * 跟每日備份各自獨立:那邊沒啟用,這邊照做;這裡產生的檔案系統永遠不自動刪。
 */
export async function POST(request: Request) {
  const key = request.headers.get("x-internal-key");
  if (!key || key !== process.env.INTERNAL_CRON_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const settings = await getSystemSettings();
  const now = taipeiDateTime(new Date());
  const due = dueOccurrence(
    {
      enabled: settings.archiveEnabled,
      every: settings.archiveEvery,
      unit: archiveUnitOf(settings.archiveUnit),
      startDate: settings.archiveStartDate,
      hour: settings.archiveHour,
      minute: settings.archiveMinute,
    },
    now,
    settings.archiveLastRunDate
  );
  if (!due) return NextResponse.json({ ran: false, reason: "沒有到期的封存" });

  // 條件式 updateMany 當原子鎖,理由同 backup-tick。
  const claimed = await prisma.systemSettings.updateMany({
    where: { id: "global", OR: [{ archiveLastRunDate: null }, { archiveLastRunDate: { lt: due } }] },
    data: { archiveLastRunDate: due },
  });
  if (claimed.count === 0) return NextResponse.json({ ran: false, reason: "被搶先跑過了" });

  try {
    const result = await runArchiveBackup();
    await prisma.systemSettings.update({ where: { id: "global" }, data: { archiveLastError: null } });
    return NextResponse.json({ ran: true, timestamp: result.timestamp });
  } catch (err) {
    // 封存可能一年才一次,失敗不能就這樣跳過:退回上次的日期,下一次心跳再試,並把原因留在設定頁。
    const message = err instanceof Error ? err.message : "備份失敗";
    await prisma.systemSettings.update({
      where: { id: "global" },
      data: { archiveLastRunDate: settings.archiveLastRunDate, archiveLastError: `${now.slice(0, 16)} ${message}` },
    });
    return NextResponse.json({ ran: false, error: message });
  }
}
