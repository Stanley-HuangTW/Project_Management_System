import { canEditMasterData } from "@/systems/materials/lib/materials";
import { loadVendors, requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { VendorsTable } from "@/systems/materials/components/VendorsTable";

/** 廠商清單:大家都能查;採購與物料管理可以新增、修改、停用。 */
export default async function VendorsPage() {
  const { role } = await requireMaterialsSession();
  const vendors = await loadVendors();
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6" data-materials-vendors>
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">廠商</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">採購往來的廠商。停用後新的選單看不到,舊資料照常顯示。</p>
      </div>
      <VendorsTable vendors={vendors} canEdit={canEditMasterData(role)} />
    </div>
  );
}
