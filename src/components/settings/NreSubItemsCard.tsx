"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { listNreSubItems } from "@/lib/actions/nreSubItems";
import { expenseTypeOfNreCategory } from "@/shared/lib/nreSubItems";
import { splitSubject } from "@/shared/lib/expenseSubjects";
import { NRE_SECTIONS, NRE_SECTION_EXPENSE_TYPE } from "@/lib/nre";

/**
 * NRE 大項 → 會計科目 → 子項:跟費用申請系統是同一份資料,只在費用申請的設定頁修改。
 * 這張卡只把目前的內容(大項名稱、科目代碼 / 名稱 / 備註、各科目底下的子項)照那邊列出來,
 * 要改按上面的按鈕過去——兩邊不會有兩套編輯畫面、也不會不一致。只有管理者看得到。
 */
export function NreSubItemsCard() {
  const [data, setData] = useState<Awaited<ReturnType<typeof listNreSubItems>> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listNreSubItems().then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div data-nre-sub-items className="max-w-4xl rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-700 dark:bg-neutral-900">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">NRE 子項(NRE 大項 → 會計科目 → 子項)</p>
        <Link
          href="/expense/settings"
          data-nre-sub-edit
          className="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
        >
          到費用申請系統設定修改 <ExternalLink size={12} />
        </Link>
      </div>
      <p className="mb-3 text-xs text-neutral-500 dark:text-neutral-400">
        這裡的內容跟<b>費用申請系統的設定</b>是同一份:大項名稱與說明、會計科目、每個科目底下的子項(費用內容說明)都在那邊修改,專案管理的 NRE 報價單與費用申請的申請表單會一起跟著改。這裡只供查看。
      </p>
      {data === null ? (
        <p className="text-xs text-neutral-400">載入中...</p>
      ) : (
        <div className="space-y-4">
          {NRE_SECTIONS.map((section) => {
            const type = NRE_SECTION_EXPENSE_TYPE[section.key];
            if (!type) return null;
            const info = data.categories[type];
            const items = data.items.filter((i) => expenseTypeOfNreCategory(i.category) === type);
            const listed = data.subjects[type];
            const known = new Set(listed.map((s) => s.key));
            // 科目清單外的(舊的子項還掛著、或沒指定科目)也列出來,才看得到全部。
            const orphans = items.filter((i) => !known.has(i.subject));
            return (
              <section key={section.key} data-nre-sub-section={section.key} className="rounded-md border border-neutral-200 dark:border-neutral-700">
                <div className="border-b border-neutral-100 bg-neutral-50 px-3 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/50">
                  <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    {info.code} {info.name}
                  </h4>
                  {info.detail && <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{info.detail}</p>}
                </div>
                <table className="w-full text-xs">
                  <thead className="text-neutral-500 dark:text-neutral-400">
                    <tr className="border-b border-neutral-100 dark:border-neutral-800">
                      <th className="w-20 px-3 py-1 text-left font-medium">會計代碼</th>
                      <th className="w-48 px-3 py-1 text-left font-medium">會計名稱</th>
                      <th className="px-3 py-1 text-left font-medium">備註</th>
                      <th className="w-64 px-3 py-1 text-left font-medium">子項</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {listed.map((s) => {
                      const { code, name } = splitSubject(s.key);
                      const subs = items.filter((i) => i.subject === s.key);
                      return (
                        <tr key={s.key} data-nre-sub-subject={s.key} className="align-top">
                          <td className="px-3 py-1 tabular-nums text-neutral-700 dark:text-neutral-200">{code}</td>
                          <td className="px-3 py-1 text-neutral-800 dark:text-neutral-100">{name}</td>
                          <td className="px-3 py-1 text-neutral-500 dark:text-neutral-400">{s.note}</td>
                          <td className="px-3 py-1 text-neutral-700 dark:text-neutral-200">{subs.length > 0 ? subs.map((i) => i.name).join("、") : "—"}</td>
                        </tr>
                      );
                    })}
                    {orphans.length > 0 && (
                      <tr data-nre-sub-subject="" className="align-top">
                        <td className="px-3 py-1" />
                        <td colSpan={2} className="px-3 py-1 text-neutral-500 dark:text-neutral-400">
                          沒有指定科目或科目已不在清單裡
                        </td>
                        <td className="px-3 py-1 text-neutral-700 dark:text-neutral-200">{orphans.map((i) => i.name).join("、")}</td>
                      </tr>
                    )}
                    {listed.length === 0 && orphans.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-2 text-neutral-400 dark:text-neutral-500">
                          還沒有設定會計科目。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
