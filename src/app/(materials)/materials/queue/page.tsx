import { redirect } from "next/navigation";
import { canEditMasterData } from "@/systems/materials/lib/materials";
import { loadVendors, requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { loadBuyers, loadQueue } from "@/systems/materials/lib/requestsServer";
import { QueueTable } from "@/systems/materials/components/QueueTable";

/** 採購佇列(採購與物料管理):所有送出的備料明細,接單、更新備料狀態。 */
export default async function QueuePage({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const { session, role } = await requireMaterialsSession();
  if (!canEditMasterData(role)) redirect("/materials");
  const includeClosed = (await searchParams).closed === "1";
  const [rows, vendors, buyers] = await Promise.all([loadQueue(includeClosed), loadVendors(), role === "MANAGER" ? loadBuyers() : Promise.resolve([])]);
  return (
    <div className="mx-auto max-w-[1400px] p-4 md:p-6" data-materials-queue>
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">採購佇列</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">各申請單送出的備料明細。接單後由你負責更新狀態(採購處理中、已下單、到貨…),申請人會收到通知;急件與需求日近的排在前面。</p>
      </div>
      <QueueTable rows={rows} vendors={vendors.filter((v) => v.active).map((v) => ({ id: v.id, name: v.name }))} buyers={buyers} meId={session.userId} isManager={role === "MANAGER"} includeClosed={includeClosed} />
    </div>
  );
}
