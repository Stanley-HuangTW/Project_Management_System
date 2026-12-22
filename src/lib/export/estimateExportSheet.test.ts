import { describe, expect, it } from "vitest";
import { estimateSheet } from "./estimateExportSheet";
import type { NreLineInput } from "./budgetExportSheets";

const line = (over: Partial<NreLineInput>): NreLineInput => ({
  phaseId: "p1",
  category: "PROTOTYPE",
  description: "ID設計",
  vendor: "",
  startDate: null,
  endDate: null,
  basis: "",
  quantity: 1,
  unitPrice: 200000,
  amount: 200000,
  note: "",
  appliedAmount: null,
  subItemName: "物料",
  subject: "6360 材料費",
  ...over,
});

const base = {
  phaseName: (id: string | null) => ({ p1: "POC", p2: "EVT1" })[id ?? ""] ?? "",
  phaseIndex: (id: string | null) => (id === "p1" ? 0 : id === "p2" ? 1 : null),
  scopeLabel: "整個專案",
  wholeProjectLabel: "整個專案",
};

describe("estimateSheet", () => {
  const sheet = estimateSheet({
    ...base,
    labour: [{ phaseId: "p1", amount: 1_000_000, applied: false }],
    proto: [
      { phaseId: "p2", product: "P100", unit: "SW", qty: 3, unitCost: 10_000, applied: false },
      { phaseId: "p1", product: "P100", unit: "HW", qty: 2, unitCost: 8_000, applied: true },
    ],
    nreLines: [
      line({}),
      line({ category: "TOOLING", description: "開模", amount: 20_000, unitPrice: 20_000, phaseId: "p2", appliedAmount: 20_000 }),
      line({ category: "TRAVEL", phaseId: null, amount: 5000, description: "出差" }),
      line({ category: "LABOUR", description: "舊的研發人力工時", amount: 7000 }),
    ],
  });
  const text = (r: number, c: number) => sheet.rows[r][c];

  it("段落順序:研發人力 → A → C → E,各段一列小計(粗體),沒有內容的段不出現", () => {
    const sections = sheet.rows.filter((_, i) => sheet.outline![i] === 0).map((r) => r[0]);
    expect(sections).toEqual(["I06 研發人力", "I01 樣機製作", "I03 模具與治具", "I05 出差費用", "全部"]);
    expect(sheet.boldRows).toHaveLength(5);
  });

  it("研發人力 = 人力規劃表估算 + 舊報價單的研發人力工時", () => {
    expect(text(0, 6)).toBe(1_007_000);
    expect(sheet.rows.filter((r) => r[0] === "I06 研發人力" && r[2] !== "I06 研發人力 小計").map((r) => r[6]).sort((a, b) => Number(a) - Number(b))).toEqual([7000, 1_000_000]);
  });

  it("I01 樣機製作:樣機計畫的台數 × 單台費用 + 報價單工作項;階段先後排", () => {
    const protoRows = sheet.rows.filter((r) => String(r[2]).startsWith("樣機計畫:"));
    expect(protoRows.map((r) => [r[1], r[2], r[4], r[5], r[6], r[7]])).toEqual([
      ["POC", "樣機計畫:P100 / HW", 2, 8000, 16_000, "已進預算"],
      ["EVT1", "樣機計畫:P100 / SW", 3, 10_000, 30_000, "未進預算"],
    ]);
    const a = sheet.rows.find((r) => r[2] === "I01 樣機製作 小計");
    expect(a?.[6]).toBe(16_000 + 30_000 + 200_000);
  });

  it("報價單的工作項標已進 / 未進;涵蓋整個專案的列階段欄寫整個專案;最後一列是合計", () => {
    expect(sheet.rows.find((r) => String(r[2]).endsWith("開模"))?.[7]).toBe("已進 20,000");
    expect(sheet.rows.find((r) => String(r[2]).endsWith("出差"))?.[1]).toBe("整個專案");
    const last = sheet.rows[sheet.rows.length - 1];
    expect(last[2]).toBe("預估費用合計");
    expect(last[6]).toBe(1_007_000 + 246_000 + 20_000 + 5000);
  });
});
