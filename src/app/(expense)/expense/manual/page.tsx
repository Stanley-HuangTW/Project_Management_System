import { requireExpenseSession } from "@/systems/expense/lib/expenseServer";
import { ManualPageContent } from "@/shared/components/pages/ManualPageContent";

/** 使用手冊(費用申請系統裡的入口):費用申請系統自己的手冊,跟其他系統的手冊分開,留在費用申請系統的外框裡。 */
export default async function ExpenseManualPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireExpenseSession();
  const { q = "" } = await searchParams;
  return <ManualPageContent base="/expense" q={q} kind="expense" />;
}
