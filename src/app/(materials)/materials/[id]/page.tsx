import Link from "next/link";
import { notFound } from "next/navigation";
import { taipeiTodayIso } from "@/shared/lib/timesheet";
import { canEditMasterData } from "@/systems/materials/lib/materials";
import { loadVendors, requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { loadRequestDetail } from "@/systems/materials/lib/requestsServer";
import { RequestDetailView } from "@/systems/materials/components/RequestDetailView";

/** 備料申請詳細:每筆明細的備料狀態與進度紀錄。申請人、採購與物料管理、能進該專案的人看得到(草稿只有申請人)。 */
export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, role } = await requireMaterialsSession();
  const detail = await loadRequestDetail(session, role, id);
  if (!detail) notFound();
  const isBuyer = canEditMasterData(role);
  const vendors = isBuyer ? (await loadVendors()).filter((v) => v.active).map((v) => ({ id: v.id, name: v.name })) : [];
  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6">
      <Link href="/materials" className="text-xs text-blue-600 hover:underline">
        ← 回備料申請
      </Link>
      <div className="mt-2">
        <RequestDetailView
          detail={detail}
          isApplicant={detail.applicantId === session.userId || role === "MANAGER"}
          isBuyer={isBuyer}
          meId={session.userId}
          isManager={role === "MANAGER"}
          vendors={vendors}
          today={taipeiTodayIso()}
        />
      </div>
    </div>
  );
}
