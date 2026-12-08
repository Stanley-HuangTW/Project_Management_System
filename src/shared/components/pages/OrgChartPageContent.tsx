import { requireSession } from "@/shared/lib/session";
import { getOrgChart } from "@/shared/actions/orgChart";
import { OrgChartView } from "@/shared/components/org/OrgChartView";
import { loadOrgUnits } from "@/shared/lib/orgUnitsServer";

/** 組織架構圖:所有人都看得到(查誰是誰的幾階主管),只有管理者能改。 */
export async function OrgChartPageContent() {
  const session = await requireSession();
  const data = await getOrgChart();
  return <OrgChartView data={data} canEdit={session.role === "ADMIN"} units={await loadOrgUnits()} />;
}
