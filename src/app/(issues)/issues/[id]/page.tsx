import { notFound } from "next/navigation";
import { requireIssueSession } from "@/systems/issues/lib/issueServer";
import { getIssueCase, listIssueUsers } from "@/systems/issues/actions/issueCases";
import { listIssueOptions } from "@/systems/issues/actions/issueOptions";
import { IssueDetailView } from "@/systems/issues/components/IssueDetailView";
import { taipeiTodayIso } from "@/shared/lib/timesheet";

export default async function IssueDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { session } = await requireIssueSession();
  const { id } = await params;
  const [detail, options, users] = await Promise.all([getIssueCase(id), listIssueOptions(), listIssueUsers()]);
  if (!detail) notFound();
  return <IssueDetailView detail={detail} options={options} users={users} currentUserId={session.userId} today={taipeiTodayIso()} />;
}
