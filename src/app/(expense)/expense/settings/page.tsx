import { redirect } from "next/navigation";
import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { getExpenseSettings } from "@/systems/expense/actions/expense";
import { ExpenseSettingsForm } from "@/systems/expense/components/ExpenseSettingsForm";
import { NreSubItemsCard } from "@/components/settings/NreSubItemsCard";

/** 簽核設定(管理者):預設簽核流程,以及 A–E 各類別的會計科目、是否沿用預設流程(不沿用才自己編人員與順序)。 */
export default async function ExpenseSettingsPage() {
  const session = await requireExpenseSession();
  if (session.role !== "ADMIN") redirect("/expense");
  const settings = await getExpenseSettings();
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">簽核設定</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
        先設「預設簽核流程」(預設:PMD → Project Leader → 研發處主管 → 總經理),各類別預設都沿用它;某一類要不一樣,取消勾選「沿用預設流程」再自己編人員與順序。簽核依序進行,一關簽完才輪到下一關,任何一關退回整張就退回。每一關誰來簽可以選專案角色(在專案管理系統的「分組角色設定」指定)、組織單位的主管(組織架構圖)、申請人往上第幾階主管、或指定一個人;每一關都能設「金額超過多少元才需要簽」。每一類的會計科目可以自己新增、刪除。
      </p>
      <ExpenseSettingsForm initial={settings} />
      <div className="mt-6" data-setting-subitems>
        <p className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
          下面是申請與專案管理系統 NRE 報價單<strong>共用的子項(費用內容說明)</strong>:每個會計科目(上面各類別的科目)底下可以自己新增子項;申請明細與報價單都是「會計科目 → 子項 → 細部資訊」。在這裡改,兩邊同步。
        </p>
        <NreSubItemsCard />
      </div>
    </div>
  );
}
