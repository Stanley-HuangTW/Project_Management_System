import Link from "next/link";
import { canEditMasterData } from "@/systems/materials/lib/materials";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { loadRequestList, type RequestScope } from "@/systems/materials/lib/requestsServer";
import { RequestsTable } from "@/systems/materials/components/RequestsTable";

const TABS: { scope: RequestScope; label: string }[] = [
  { scope: "mine", label: "我的備料" },
  { scope: "board", label: "我的專案的備料" },
  { scope: "all", label: "全部(採購)" },
];

/** 備料申請清單:我自己的(含草稿)、我能進的專案裡別人的、(採購與物料管理)全部送出的。 */
export default async function MaterialsHomePage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const { session, role } = await requireMaterialsSession();
  const buyer = canEditMasterData(role);
  const wanted = (await searchParams).scope;
  const scope: RequestScope = wanted === "board" ? "board" : wanted === "all" && buyer ? "all" : "mine";
  const rows = await loadRequestList(session, role, scope);
  const tabs = TABS.filter((t) => t.scope !== "all" || buyer);
  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6" data-materials-home>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">備料申請</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">送出備料申請後,採購會接單並更新備料狀態(處理中、已下單、到貨…),你可以在這裡追蹤每一筆;被退回的明細要補資料。</p>
        </div>
        <Link href="/materials/new" data-testid="new-request" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
          新增備料申請
        </Link>
      </div>
      <div className="mb-3 flex gap-1 border-b border-neutral-200 dark:border-neutral-700">
        {tabs.map((t) => (
          <Link
            key={t.scope}
            href={t.scope === "mine" ? "/materials" : `/materials?scope=${t.scope}`}
            className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${scope === t.scope ? "border-violet-600 font-medium text-violet-700 dark:text-violet-300" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      <RequestsTable
        rows={rows}
        showApplicant={scope !== "mine"}
        empty={scope === "mine" ? "你還沒有備料申請。按「新增備料申請」開始。" : scope === "board" ? "你能進的專案裡還沒有別人送出的備料申請。" : "目前沒有送出的備料申請。"}
      />
    </div>
  );
}
