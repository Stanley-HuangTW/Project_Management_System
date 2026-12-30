import Link from "next/link";
import { requireSession } from "@/shared/lib/session";
import { ManualTourFrame } from "@/components/manual/ManualTourFrame";

/** 使用導覽:用示範資料自動播放一遍最常用的操作(章節見 docs/manual-tour.html);屬於使用手冊的一部分。 */
export default async function ManualTourPage() {
  await requireSession();
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6" data-manual-tour>
      <Link href="/manual" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
        ← 回使用手冊
      </Link>
      <h1 className="mt-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">使用導覽</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        跟著畫面走一遍:看板、項目、甘特圖、風險、閘門、預算、工時與簽核,約四分鐘。畫面是示範資料,人名與專案都是虛構的。可以暫停、上一步、下一步,或直接跳到某一章。
      </p>
      <ManualTourFrame />
    </div>
  );
}
