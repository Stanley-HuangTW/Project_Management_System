import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { loadPickerOptions, loadRequestDetail } from "@/systems/materials/lib/requestsServer";
import { RequestForm } from "@/systems/materials/components/RequestForm";

/** 修改備料申請草稿(只有申請人本人、而且還沒送出時)。 */
export default async function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, role } = await requireMaterialsSession();
  const detail = await loadRequestDetail(session, role, id);
  if (!detail) notFound();
  if (detail.status !== "DRAFT" || (detail.applicantId !== session.userId && role !== "MANAGER")) redirect(`/materials/${id}`);
  const options = await loadPickerOptions(session);
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <Link href={`/materials/${id}`} className="text-xs text-blue-600 hover:underline">
        ← 回 {detail.number}
      </Link>
      <h1 className="mb-3 mt-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">修改備料申請草稿</h1>
      <RequestForm
        options={options}
        initial={{
          id: detail.id,
          title: detail.title,
          purpose: detail.purpose,
          boardId: detail.boardId,
          phaseId: detail.phaseId,
          product: detail.product,
          neededBy: detail.neededBy,
          urgent: detail.urgent,
          lines: detail.lines.map((l) => ({ partId: l.partId, partNoText: l.partId ? "" : l.partNo, name: l.name, spec: l.spec, qty: l.qty, unit: l.unit, neededBy: l.neededBy, note: l.note, bomLineId: l.bomLineId })),
        }}
      />
    </div>
  );
}
