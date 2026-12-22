import { NRE_SECTIONS } from "@/lib/nre";
import type { SheetSpec } from "@/lib/export/budgetWorkbook";
import { sortByPhase, type NreLineInput } from "@/lib/export/budgetExportSheets";

/**
 * 預估費用(預算頁匯出的一張表):依「研發人力、I01 樣機製作、I02 物料設備-測試、I03 模具與治具、I04 委外與認證、I05 出差費用」分段,
 * 每段一列小計(粗體、可收合)、底下是明細:
 *  - 研發人力:各階段人力規劃表的估算(加上舊報價單的研發人力工時);
 *  - I01 樣機製作:報價單列出來的工作項,加上「樣機計畫」——各階段各產品各用途要幾台 × 單台費用(樣機 BOM 的單台成本)= 預估費用;
 *  - B ~ E:報價單的工作項。
 * 最後一列是全部的合計。每一筆標「已進預算」或「未進預算」(要經過預算申請單核准才進核准預算)。純函式。
 */

export type EstimateLabourInput = { phaseId: string; amount: number; applied: boolean };
export type EstimateProtoInput = { phaseId: string; product: string; unit: string; qty: number; unitCost: number; applied: boolean };

const SECTION_KEYS = ["A", "B", "C", "D", "E", "LABOUR"] as const; // I01 → I06
type SectionKey = (typeof SECTION_KEYS)[number];

const SECTION_LABEL: Record<SectionKey, string> = {
  LABOUR: "I06 研發人力",
  A: "I01 樣機製作",
  B: "I02 物料設備-測試",
  C: "I03 模具與治具",
  D: "I04 委外與認證",
  E: "I05 出差費用",
};

/** NRE 類別 → 預估費用的哪一段;舊資料的研發人力工時算研發人力。 */
function sectionOfNre(category: string): SectionKey {
  if (category === "LABOUR") return "LABOUR";
  const section = NRE_SECTIONS.find((s) => (s.categories as string[]).includes(category));
  return (section?.key as SectionKey | undefined) ?? "D";
}

const stateOf = (applied: boolean) => (applied ? "已進預算" : "未進預算");

export function estimateSheet(input: {
  nreLines: NreLineInput[];
  labour: EstimateLabourInput[];
  proto: EstimateProtoInput[];
  phaseName: (id: string | null) => string;
  phaseIndex: (id: string | null) => number | null;
  scopeLabel: string;
  wholeProjectLabel: string;
}): SheetSpec {
  const { phaseName, phaseIndex } = input;
  const rows: SheetSpec["rows"] = [];
  const outline: number[] = [];
  const boldRows: number[] = [];
  let grand = 0;

  for (const key of SECTION_KEYS) {
    type Detail = { phaseId: string | null; row: SheetSpec["rows"][number]; amount: number };
    const details: Detail[] = [];
    const section = SECTION_LABEL[key];

    if (key === "LABOUR") {
      for (const l of input.labour) {
        details.push({ phaseId: l.phaseId, amount: l.amount, row: [section, phaseName(l.phaseId), "人力規劃表的估算(各單位人月 × 月薪)", "人力規劃表", null, null, l.amount, stateOf(l.applied), null] });
      }
    }
    if (key === "A") {
      for (const p of input.proto) {
        const amount = p.qty * p.unitCost;
        details.push({
          phaseId: p.phaseId,
          amount,
          row: [section, phaseName(p.phaseId), `樣機計畫:${p.product} / ${p.unit}`, "樣機計畫 × 樣機 BOM 單台成本", p.qty, p.unitCost, amount, stateOf(p.applied), null],
        });
      }
    }
    for (const l of input.nreLines.filter((x) => sectionOfNre(x.category) === key)) {
      details.push({
        phaseId: l.phaseId,
        amount: l.amount,
        row: [
          section,
          l.phaseId === null ? input.wholeProjectLabel : phaseName(l.phaseId),
          [l.subItemName, l.description].filter(Boolean).join(" / ") || l.subject || "(未填)",
          [l.vendor, "報價單"].filter(Boolean).join("・"),
          l.quantity,
          l.unitPrice,
          l.amount,
          l.appliedAmount !== null ? `已進 ${l.appliedAmount.toLocaleString("zh-TW")}` : "未進預算",
          l.note || null,
        ],
      });
    }
    if (details.length === 0) continue;

    const ordered = sortByPhase(details, (d) => (d.phaseId === null ? null : phaseIndex(d.phaseId)));
    const subtotal = ordered.reduce((t, d) => t + d.amount, 0);
    grand += subtotal;
    boldRows.push(rows.length);
    outline.push(0);
    rows.push([section, null, `${section} 小計`, null, null, null, subtotal, null, null]);
    for (const d of ordered) {
      outline.push(1);
      rows.push(d.row);
    }
  }

  boldRows.push(rows.length);
  outline.push(0);
  rows.push(["全部", null, "預估費用合計", null, null, null, grand, null, null]);

  return {
    name: "預估費用",
    title: `預估費用(${input.scopeLabel})`,
    note: "預估費用 = NRE 報價單的各項,加上研發人力(人力規劃表)與樣機製作(樣機計畫的台數 × 樣機 BOM 單台成本)的估算;「未進預算」= 還沒經預算申請單核准。左邊的 1、2 按鈕可以收合明細",
    columns: [
      { header: "大項", width: 18 },
      { header: "階段", width: 14 },
      { header: "項目", width: 40 },
      { header: "來源 / 廠商", width: 26 },
      { header: "台數 / 數量", kind: "number", width: 11, noSum: true },
      { header: "單台費用 / 單價", kind: "money", width: 16, noSum: true },
      { header: "預估費用", kind: "money" },
      { header: "核准預算", width: 16 },
      { header: "備註", width: 22 },
    ],
    rows,
    outline,
    boldRows,
    autoFilter: false,
  };
}
