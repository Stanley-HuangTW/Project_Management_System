import Link from "next/link";
import { requireIssueSession } from "@/systems/issues/lib/issueServer";
import { ManualTourFrame } from "@/components/manual/ManualTourFrame";

/** 使用導覽(ISSUE TRACKER):用示範資料自動播放一遍最常用的操作(回報、列表、案件頁與流程、簽核、Mantis、統整與工時);屬於使用手冊的一部分。 */
export default async function IssueManualTourPage() {
  await requireIssueSession();
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6" data-manual-tour>
      <Link href="/issues/manual" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
        ← 回使用手冊
      </Link>
      <h1 className="mt-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">使用導覽</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        跟著畫面走一遍:回報案件(含附件、維修配件、手機快速版)、案件列表、案件頁與流程、簽核與結案(含代理人)、Mantis、統整與工時。畫面是示範資料,人名與客戶都是虛構的。可以暫停、上一步、下一步,或直接跳到某一章。
      </p>
      <ManualTourFrame kind="issues" />
    </div>
  );
}
