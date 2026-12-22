"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createIssueCase } from "@/systems/issues/actions/issueCases";
import { partLabel, type IssueOptionDto } from "@/systems/issues/lib/issueOptions";
import { emptyIssueInput, type IssueCaseInput } from "@/systems/issues/lib/issueTypes";
import { actionErrorMessage } from "@/shared/lib/userError";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { IssueFilePicker } from "./IssueFilePicker";
import { uploadFilesToCase } from "./issueUpload";

const field = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-3 text-base outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900";

function Block({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-200">{label}</div>
      {children}
      {hint && <div className="mt-1 text-xs text-neutral-400">{hint}</div>}
    </div>
  );
}

/**
 * 手機快速回報:單欄、大按鈕、只放必要欄位,最下面固定一條「送出回報」。
 * 拍照直接開相機,適合在現場拍配件、機器就送出。其餘欄位(優先級、保固…)送出後在案件頁補。
 */
export function IssueQuickForm({ options, reporterName, today }: { options: IssueOptionDto[]; reporterName: string; today: string }) {
  const router = useRouter();
  const { notify } = useDialogs();
  const [v, setV] = useState<IssueCaseInput>(emptyIssueInput(today));
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof IssueCaseInput>(k: K, value: IssueCaseInput[K]) => setV((cur) => ({ ...cur, [k]: value }));
  const active = (kind: IssueOptionDto["kind"]) => options.filter((o) => o.kind === kind && o.active);
  const repair = v.kind === "REPAIR";

  function pickCustomer(id: string) {
    const c = options.find((o) => o.id === id);
    setV((cur) => ({ ...cur, customerId: id || null, regionId: c?.defaultRegionId ?? cur.regionId }));
  }
  const togglePart = (id: string) => set("partIds", v.partIds.includes(id) ? v.partIds.filter((x) => x !== id) : [...v.partIds, id]);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const out = await createIssueCase(v);
      const failed = await uploadFilesToCase(out.id, files);
      if (failed.length > 0) await notify(`案件已建立,但這些附件沒有傳成功,請到案件頁重新上傳:\n${failed.join("\n")}`, { title: "附件上傳" });
      router.push(`/issues/${out.id}`);
    } catch (err) {
      setError(actionErrorMessage(err, "送出失敗"));
      setSaving(false);
    }
  }

  const kindBtn = (k: IssueCaseInput["kind"], label: string) => (
    <button
      type="button"
      onClick={() => set("kind", k)}
      className={`min-h-12 flex-1 rounded-lg border px-3 py-3 text-base font-medium ${v.kind === k ? "border-blue-600 bg-blue-600 text-white" : "border-neutral-300 bg-white text-neutral-700 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-200"}`}
      aria-pressed={v.kind === k}
      data-testid={`quick-kind-${k}`}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-lg space-y-5 p-4 pb-28" data-testid="issue-quick-form">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">手機快速回報</h1>
        <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
          回報人:<span className="font-medium text-neutral-800 dark:text-neutral-100" data-testid="reporter-name">{reporterName}</span>(自動帶入)。發生日期是今天,其餘資料送出後在案件頁補。
        </p>
      </div>

      <Block label="這是哪一種?">
        <div className="flex gap-2">
          {kindBtn("ISSUE", "問題 Issue")}
          {kindBtn("REPAIR", "維修 Repair")}
        </div>
      </Block>

      <Block label="客戶 *">
        <select value={v.customerId ?? ""} onChange={(e) => pickCustomer(e.target.value)} className={field} data-testid="quick-customer">
          <option value="">選擇客戶</option>
          {active("CUSTOMER").map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </Block>

      <Block label="產品型號 *">
        <select value={v.productId ?? ""} onChange={(e) => set("productId", e.target.value || null)} className={field} data-testid="quick-product">
          <option value="">選擇產品型號</option>
          {active("PRODUCT").map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </Block>

      {repair && (
        <>
          <Block label="機器 QR code 或序號 *">
            <input value={v.qrCode} onChange={(e) => set("qrCode", e.target.value)} placeholder="例:M2-6419" className={field} data-testid="quick-qr" />
          </Block>
          <Block label="隨機配件(這次一起送修的)" hint="例如充電器、遙控器、電池;缺的、壞的也寫上,會成為案件的「配件清點」。">
            <textarea rows={3} value={v.accessories ?? ""} onChange={(e) => set("accessories", e.target.value)} className={field} data-testid="quick-accessories" />
          </Block>
          <Block label="要更換的零件(可多選)" hint="不確定可以不選。">
            <div className="flex flex-wrap gap-2">
              {active("PART").map((o) => {
                const on = v.partIds.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => togglePart(o.id)}
                    aria-pressed={on}
                    className={`min-h-11 rounded-full border px-4 py-2 text-sm ${on ? "border-blue-600 bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300" : "border-neutral-300 text-neutral-700 dark:border-neutral-600 dark:text-neutral-200"}`}
                  >
                    {on ? "✓ " : ""}{partLabel(o)}
                  </button>
                );
              })}
              {active("PART").length === 0 && <span className="text-sm text-neutral-400">還沒有零件選項</span>}
            </div>
          </Block>
        </>
      )}

      <Block label={repair ? "問題描述(選填)" : "問題描述 *"}>
        <textarea rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} className={field} data-testid="quick-description" />
      </Block>

      <Block label={repair ? "配件 / 零件照片" : "照片或檔案"}>
        <IssueFilePicker files={files} onChange={(next, problems) => { setFiles(next); setError(problems.length ? problems.join(";") : null); }} disabled={saving} big />
      </Block>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">{error}</div>}

      {/* 右邊留位置給右下角的「?」說明鈕,不然會蓋住送出鈕的右端。 */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-200 bg-white/95 p-3 pr-20 backdrop-blur dark:border-neutral-700 dark:bg-neutral-900/95">
        <button
          type="button"
          onClick={() => void submit()}
          disabled={saving}
          className="mx-auto block min-h-12 w-full max-w-lg rounded-lg bg-blue-600 px-4 py-3 text-base font-semibold text-white disabled:opacity-50"
          data-testid="quick-submit"
        >
          {saving ? "送出中…" : "送出回報"}
        </button>
      </div>
    </div>
  );
}
