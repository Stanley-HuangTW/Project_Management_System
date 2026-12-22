import { redirect } from "next/navigation";
import Link from "next/link";
import { canEditMasterData } from "@/systems/materials/lib/materials";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { PartImportForm } from "@/systems/materials/components/PartImportForm";

/** 料號 Excel 匯入(採購與物料管理):選檔 → 預覽 → 確認。 */
export default async function PartImportPage() {
  const { role } = await requireMaterialsSession();
  if (!canEditMasterData(role)) redirect("/materials/parts");
  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <div className="mb-4">
        <Link href="/materials/parts" className="text-xs text-blue-600 hover:underline">
          ← 回料號清單
        </Link>
        <h1 className="mt-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">Excel 匯入料號</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">先預覽、確認沒問題再匯入。有錯誤的列不會寫入,其餘照匯;檔案裡重複的料號只採用第一次出現的那一列。</p>
      </div>
      <PartImportForm />
    </div>
  );
}
