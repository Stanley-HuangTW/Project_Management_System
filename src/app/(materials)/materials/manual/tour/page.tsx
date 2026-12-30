import Link from "next/link";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { ManualTourFrame } from "@/components/manual/ManualTourFrame";

/** 使用導覽(物料採購系統):用示範資料自動播放一遍最常用的操作(料號與廠商、備料申請、採購處理、追蹤進度、角色設定);屬於使用手冊的一部分。 */
export default async function MaterialsManualTourPage() {
  await requireMaterialsSession();
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6" data-manual-tour>
      <Link href="/materials/manual" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
        ← 回使用手冊
      </Link>
      <h1 className="mt-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">使用導覽</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        跟著畫面走一遍:料號與廠商(含 Excel 匯入)、備料申請(含從專案 BOM 帶入)、採購佇列與備料狀態更新、申請人追蹤與通知、角色設定。畫面是示範資料,人名、專案與廠商都是虛構的。可以暫停、上一步、下一步,或直接跳到某一章。
      </p>
      <ManualTourFrame kind="materials" />
    </div>
  );
}
