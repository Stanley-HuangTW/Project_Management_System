import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { ManualPageContent } from "@/shared/components/pages/ManualPageContent";

/** 使用手冊(物料採購系統裡的入口):物料採購系統自己的手冊,跟其他系統的手冊分開,留在物料採購系統的外框裡。 */
export default async function MaterialsManualPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireMaterialsSession();
  const { q = "" } = await searchParams;
  return <ManualPageContent base="/materials" q={q} kind="materials" />;
}
