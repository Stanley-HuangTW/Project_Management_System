import Link from "next/link";
import { requireMaterialsSession } from "@/systems/materials/lib/materialsServer";
import { loadPickerOptions } from "@/systems/materials/lib/requestsServer";
import { RequestForm } from "@/systems/materials/components/RequestForm";

/** 新增備料申請。 */
export default async function NewRequestPage() {
  const { session } = await requireMaterialsSession();
  const options = await loadPickerOptions(session);
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <Link href="/materials" className="text-xs text-blue-600 hover:underline">
        ← 回備料申請
      </Link>
      <h1 className="mb-3 mt-1 text-lg font-semibold text-neutral-900 dark:text-neutral-100">新增備料申請</h1>
      <RequestForm options={options} />
    </div>
  );
}
