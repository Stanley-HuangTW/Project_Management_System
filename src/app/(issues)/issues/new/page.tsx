import { headers } from "next/headers";
import { requireIssueSession } from "@/systems/issues/lib/issueServer";
import { listIssueOptions } from "@/systems/issues/actions/issueOptions";
import { listIssueUsers } from "@/systems/issues/actions/issueCases";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { IssueForm } from "@/systems/issues/components/IssueForm";
import { emptyIssueInput } from "@/systems/issues/lib/issueTypes";
import { loadConnection } from "@/systems/issues/lib/issueMantisServer";
import { QuickReportQr } from "@/systems/issues/components/QuickReportQr";

export default async function NewIssuePage() {
  const { session, role } = await requireIssueSession();
  const [options, users] = await Promise.all([listIssueOptions(), listIssueUsers()]);
  const handling = role === "MANAGER" || role === "HANDLER";
  const mantisEnabled = !!(await loadConnection())?.enabled;
  // QR Code 要給手機掃,網址用對外的那個(APP_BASE_URL);沒設定就用這次連進來的網址。
  const h = await headers();
  const base = process.env.APP_BASE_URL || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">回報新案件</h1>
      <p className="mb-2 text-sm text-neutral-500 dark:text-neutral-400">案件編號(CS + 發生日期 + 當月流水號)會在送出時自動產生,不會重複。</p>
      <QuickReportQr url={`${base.replace(/\/$/, "")}/issues/new/quick`} />
      <IssueForm
        mode="create"
        initial={emptyIssueInput(taipeiTodayIso())}
        options={options}
        users={users}
        canEditReport
        canEditHandling={handling}
        canAssign={role === "MANAGER"}
        mantisCreatable={handling && mantisEnabled}
        reporterName={session.name}
      />
    </div>
  );
}
