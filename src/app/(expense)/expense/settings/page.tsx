import { redirect } from "next/navigation";
import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { getExpenseSettings } from "@/systems/expense/actions/expense";
import { ExpenseSettingsForm } from "@/systems/expense/components/ExpenseSettingsForm";

/** 簽核設定(管理者):每一種申請要簽哪些關、順序,總經理與他的金額門檻。 */
export default async function ExpenseSettingsPage() {
  const session = await requireExpenseSession();
  if (session.role !== "ADMIN") redirect("/expense");
  const settings = await getExpenseSettings();
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">簽核設定</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
        簽核依序進行,一關簽完才輪到下一關,任何一關退回整張就退回。每一關誰來簽可以選專案角色(在專案管理系統的「分組角色設定」指定)、組織單位的主管(組織架構圖)、申請人往上第幾階主管、或指定一個人;每一關都能設「金額超過多少元才需要簽」。
      </p>
      <ExpenseSettingsForm initial={settings} />
    </div>
  );
}
