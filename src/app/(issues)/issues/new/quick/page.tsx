import Link from "next/link";
import { requireIssueSession } from "@/systems/issues/lib/issueServer";
import { listIssueOptions } from "@/systems/issues/actions/issueOptions";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { IssueQuickForm } from "@/systems/issues/components/IssueQuickForm";

/** 手機快速回報:單欄、大按鈕、可以直接拍照,給在現場用手機回報(尤其是維修案件拍配件)。完整表單在 /issues/new。 */
export default async function QuickIssuePage() {
  const { session } = await requireIssueSession();
  const options = await listIssueOptions();
  return (
    <>
      <IssueQuickForm options={options} reporterName={session.name} today={taipeiTodayIso()} />
      <div className="px-4 pb-24 text-center">
        <Link href="/issues/new" className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400">
          要填完整資料?改用完整表單
        </Link>
      </div>
    </>
  );
}
