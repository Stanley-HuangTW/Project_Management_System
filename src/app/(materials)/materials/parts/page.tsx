import { canEditMasterData } from "@/systems/materials/lib/materials";
import { loadParts, loadVendors, requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { PartsTable } from "@/systems/materials/components/PartsTable";

/** 料號清單:大家都能查;採購與物料管理可以新增、修改、停用。 */
export default async function PartsPage() {
  const { role } = await requireMaterialsSession();
  const [parts, vendors] = await Promise.all([loadParts(), loadVendors()]);
  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6" data-materials-parts>
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">料號</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">備料申請時從這裡選料。用過的料號只能停用、不能刪除;停用後新的申請選不到,舊資料照常顯示。</p>
      </div>
      <PartsTable parts={parts} vendors={vendors.filter((v) => v.active).map((v) => ({ id: v.id, name: v.name }))} canEdit={canEditMasterData(role)} />
    </div>
  );
}
