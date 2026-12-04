import { redirect } from "next/navigation";
import { requireExpenseSession } from "@/lib/expenseServer";
import { getExpenseSettings } from "@/lib/actions/expense";
import { ExpenseSettingsForm } from "@/components/expense/ExpenseSettingsForm";

/** 簽核設定(管理者):每一種申請要簽哪些關、順序,總經理與他的金額門檻。 */
export default async function ExpenseSettingsPage() {
  const session = await requireExpenseSession();
  if (session.role !== "ADMIN") redirect("/expense");
  const settings = await getExpenseSettings();
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <h1 className="mb-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">簽核設定</h1>
      <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
        簽核依序進行,一關簽完才輪到下一關,任何一關退回整張就退回。PM 是專案的 PMD、PL 是專案的 Team Leader(在專案管理系統的「分組角色設定」指定),直屬主管來自組織架構圖。
      </p>
      <ExpenseSettingsForm initial={settings} />
    </div>
  );
}
