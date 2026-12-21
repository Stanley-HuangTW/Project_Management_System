"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { BoardWithData } from "@/shared/types/board";
import { Download } from "lucide-react";
import { listBudgetPhases } from "@/lib/actions/labourSheet";
import { exportBudgetWorkbook } from "@/lib/actions/budgetExport";
import { BUDGET_EXPORT_PARTS } from "@/lib/export/budgetExportSheets";
import { actionErrorMessage } from "@/shared/lib/userError";
import { useDialogs } from "@/shared/components/ui/DialogProvider";
import { getMyBudgetAccess } from "@/lib/actions/dmScope";
import { BudgetPanel } from "./BudgetPanel";
import { NreQuoteSheet } from "./NreQuoteSheet";
import { NreProjectTable } from "./NreProjectTable";
import { LabourPlanTable } from "./LabourPlanTable";
import { LabourSheet } from "./LabourSheet";
import { ProtoSection } from "./ProtoSection";
import { BomTable } from "./BomTable";

type PhaseOption = { id: string; name: string; itemId: string | null };

/** 階段下拉裡「整個專案(全部階段合計)」那一項的值——不是任何一個階段的 id。 */
const WHOLE_PROJECT = "__project__";

/**
 * 預算 on a board: one 預算階段 at a time.
 *
 * 階段來自「人力表」上畫出來的那幾段(EFS、EVT、DVT1……),而不是看板最上層
 * 那幾列工作項:預算是計畫,DVT1 與 DVT2 是兩段各自要編預算的計畫,即使它們
 * 對到看板上同一列。用工作項當範圍的話,那兩段會被擠成一筆,誰也看不出哪
 * 一段花得多。
 *
 * The whole-project figure lives on the 專案群組 page, where the project is.
 */
export function BoardBudget({ board }: { board: BoardWithData }) {
  const [phases, setPhases] = useState<PhaseOption[] | null>(null);
  const [phaseId, setPhaseId] = useState("");
  // 人力規劃橫跨所有階段,所以它不在階段面板裡面,而是跟它並排的另一個視圖。
  const [rawView, setView] = useState<"phase" | "nre" | "sheet" | "proto" | "bom" | "labour">("phase");
  // 看不到預算金額的人(不是管理者、看板擁有者、專案負責角色、看板指名的人或組織主管),這幾個分頁(都是金額)整個不放;伺服器那邊也會擋。
  const [hideBudget, setHideBudget] = useState(false);
  const { notify } = useDialogs();
  const [exporting, setExporting] = useState(false);
  const moneyViews = ["phase", "nre", "bom", "labour"];
  const view = hideBudget && moneyViews.includes(rawView) ? "sheet" : rawView;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [result, access] = await Promise.all([listBudgetPhases(board.id), getMyBudgetAccess(board.id)]);
      if (cancelled) return;
      setHideBudget(access.hideBudget);
      setPhases(result);
      // 預設看「整個專案(全部階段合計)」,要看哪一段再選。只在還沒選過(或選的階段已經不在了)的時候
      // 才套預設 —— 每次回到這個分頁都重設的話,剛看到一半的階段會被跳掉。
      setPhaseId((current) =>
        current === WHOLE_PROJECT || result.some((p) => p.id === current) ? current : WHOLE_PROJECT
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [board.id]);

  /**
   * 匯出 Excel:階段預算分頁 = 這個範圍(整個專案 / 選的階段)的全部——階段預算、NRE 報價單、人力表、樣機計畫、樣機 BOM、人力規劃彙總,
   * 一個檔案、一張表一個工作表;NRE 報價單分頁選整個專案 = 各階段的 NRE 報價單。單一階段的 NRE 報價單有自己的匯出入(在表上)。
   */
  async function exportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const out = await exportBudgetWorkbook(board.id, phaseId || WHOLE_PROJECT, view === "nre" ? ["nre", "estimate"] : BUDGET_EXPORT_PARTS);
      if ("error" in out) {
        await notify(out.error, { title: "無法匯出" });
        return;
      }
      const bytes = Uint8Array.from(atob(out.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      await notify(actionErrorMessage(err, "匯出失敗"), { title: "無法匯出" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        {(
          [
            ["phase", "階段預算"],
            ["nre", "NRE 報價單"],
            ["sheet", "人力表"],
            ["proto", "樣機計畫"],
            ["bom", "樣機 BOM"],
            ["labour", "人力規劃彙總"],
          ] as const
        )
          .filter(([id]) => !(hideBudget && moneyViews.includes(id)))
          .map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`rounded-md px-2.5 py-1 text-sm ${
              view === id
                ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "sheet" ? (
        <LabourSheet boardId={board.id} />
      ) : view === "proto" ? (
        <ProtoSection boardId={board.id} />
      ) : view === "bom" ? (
        <BomTable boardId={board.id} />
      ) : view === "labour" ? (
        <LabourPlanTable boardId={board.id} />
      ) : phases === null ? (
        <p className="text-sm text-neutral-400 dark:text-neutral-500">載入中...</p>
      ) : phases.length === 0 ? (
        // 分頁列留在上面沒有被這段擋掉 —— 要新增階段得去「人力表」,把入口
        // 一起藏起來的話就沒地方可以去了。
        <p className="rounded-md border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400 dark:border-neutral-700 dark:text-neutral-500">
          這個看板還沒有預算階段。到「人力表」上新增階段(EFS、EVT、DVT……),預算就掛在它身上。
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
              {view === "nre" ? "NRE 報價單" : "預算管控"}
            </h2>
            <select
              value={phaseId}
              onChange={(e) => setPhaseId(e.target.value)}
              className="rounded-md border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-blue-500 dark:border-neutral-600 dark:bg-neutral-900"
            >
              <option value={WHOLE_PROJECT}>整個專案(全部階段合計)</option>
              {phases.map((phase) => (
                <option key={phase.id} value={phase.id}>
                  {phase.name}
                  {phase.itemId ? "" : "(未對應看板)"}
                </option>
              ))}
            </select>
            {(view === "phase" || (view === "nre" && phaseId === WHOLE_PROJECT)) && (
              <button
                type="button"
                data-budget-export
                onClick={() => void exportExcel()}
                disabled={exporting}
                title={
                  view === "nre"
                    ? "把各階段的 NRE 報價單匯出成 Excel(一個檔案)"
                    : phaseId === WHOLE_PROJECT
                      ? "把整個專案各階段的預算、NRE 報價單、人力表、樣機計畫、樣機 BOM、人力規劃彙總匯出成 Excel(一個檔案、一張表一個工作表)"
                      : "把這個階段的預算、NRE 報價單、人力表、樣機計畫、樣機 BOM 匯出成 Excel(一個檔案、一張表一個工作表)"
                }
                className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <Download size={13} /> {exporting ? "匯出中..." : "匯出 Excel"}
              </button>
            )}
            {phaseId === WHOLE_PROJECT ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {view === "nre"
                  ? "全部階段的報價單合計。"
                  : "全部階段合計,唯讀:核准預算是各階段核准金額加總,實際花費是這個看板上所有工作項的。"}
              </p>
            ) : view === "nre" ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                報價單按「人力表」上的階段各填一份。
              </p>
            ) : (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                預算按「人力表」上的階段核准。實際花費記在對應到的那一列工作項底下,沒對應的階段
                只有預估、還沒有實際數字可以對。整個專案的總預算在
                {board.programId ? (
                  <Link
                    href={`/programs/${board.programId}`}
                    className="mx-0.5 text-blue-600 hover:underline"
                  >
                    專案群組
                  </Link>
                ) : (
                  <span className="mx-0.5">專案群組</span>
                )}
                頁面。
              </p>
            )}
          </div>

          {phaseId === WHOLE_PROJECT ? (
            view === "nre" ? (
              <NreProjectTable key={phaseId} boardId={board.id} />
            ) : (
              <>
                <p className="rounded-md border border-dashed border-neutral-300 p-2 text-xs text-neutral-500 dark:border-neutral-600 dark:text-neutral-400">
                  這是整個專案的合計,不能在這裡設定預算、登記訂單或支出。要編輯請在上面選單一階段。
                </p>
                <BudgetPanel key={phaseId} scope={{ kind: "board", id: board.id }} />
              </>
            )
          ) : (
            phaseId &&
            (view === "nre" ? (
              <NreQuoteSheet key={phaseId} phaseId={phaseId} />
            ) : (
              <BudgetPanel key={phaseId} scope={{ kind: "phase", id: phaseId }} />
            ))
          )}
        </>
      )}
    </div>
  );
}
