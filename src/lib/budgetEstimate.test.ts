import { describe, expect, it } from "vitest";
import { combineEstimates, estimateByCategory, estimateTotal } from "./budgetEstimate";
import { COST_CATEGORIES } from "./budget";

const nre = (byCategory: Record<string, number>, applied: Record<string, number> = {}) => ({
  byCategory,
  appliedByCategory: applied,
  unappliedByCategory: {},
});

describe("estimateByCategory", () => {
  it("研發人力:人力規劃表的估算也算進預估費用,還沒核准就是「都沒進」", () => {
    const cells = estimateByCategory(nre({}), [{ category: "LABOUR", estimate: 18_029_996, approved: 0 }]);
    expect(cells.LABOUR).toMatchObject({ total: 18_029_996, plan: 18_029_996, nre: 0, applied: 0, unapplied: 18_029_996, state: "out" });
  });

  it("樣機製作:NRE 報價 + BOM × 樣機計畫估算", () => {
    const cells = estimateByCategory(nre({ MATERIAL: 1_160_000 }), [{ category: "MATERIAL", estimate: 6_129_316, approved: 0 }]);
    expect(cells.MATERIAL).toMatchObject({ total: 7_289_316, nre: 1_160_000, plan: 6_129_316, state: "out" });
  });

  it("核准預算 = 估算 + 已帶入的報價:估算核準了、報價沒進 → 部分進了", () => {
    const cells = estimateByCategory(nre({ MATERIAL: 1000 }, { MATERIAL: 0 }), [{ category: "MATERIAL", estimate: 5000, approved: 5000 }]);
    expect(cells.MATERIAL).toMatchObject({ applied: 5000, unapplied: 1000, state: "partial" });
  });

  it("估算與報價都進了 → 都進了;已帶入的報價不會被當成估算進了", () => {
    const both = estimateByCategory(nre({ MATERIAL: 1000 }, { MATERIAL: 1000 }), [{ category: "MATERIAL", estimate: 5000, approved: 6000 }]);
    expect(both.MATERIAL).toMatchObject({ applied: 6000, unapplied: 0, state: "in" });
    const onlyNre = estimateByCategory(nre({ MATERIAL: 1000 }, { MATERIAL: 1000 }), [{ category: "MATERIAL", estimate: 5000, approved: 1000 }]);
    expect(onlyNre.MATERIAL).toMatchObject({ applied: 1000, unapplied: 5000, state: "partial" });
  });

  it("其他類別只有報價;沒有金額的類別不出現;合計是各類別相加", () => {
    const cells = estimateByCategory(nre({ TOOLING: 2_720_000 }), [{ category: "LABOUR", estimate: 100, approved: 0 }]);
    expect(Object.keys(cells).sort()).toEqual(["LABOUR", "TOOLING"]);
    expect(cells.TOOLING).toMatchObject({ plan: 0, state: "out" });
    expect(estimateTotal(cells)).toBe(2_720_100);
  });
});

describe("類別順序", () => {
  it("研發人力在最前面,其餘照 NRE 的 A → E:樣機製作、物料設備-測試、模具與治具、委外設計、委外認證、出差費用", () => {
    expect(COST_CATEGORIES).toEqual(["LABOUR", "MATERIAL", "OTHER", "TOOLING", "OUTSOURCING", "CERTIFICATION", "TRAVEL"]);
  });
});

describe("類別名稱", () => {
  it("預算頁的類別名稱跟 NRE 報價單畫面上的名稱一致(都是報價單的 A ~ E)", async () => {
    const { NRE_COST_CATEGORY, NRE_DISPLAY_LABELS } = await import("./nre");
    const { CATEGORY_LABELS } = await import("./budget");
    for (const [nreCategory, label] of Object.entries(NRE_DISPLAY_LABELS)) {
      expect(CATEGORY_LABELS[NRE_COST_CATEGORY[nreCategory as keyof typeof NRE_COST_CATEGORY]]).toBe(label);
    }
  });
});

describe("I04 委外與認證合併成一列", () => {
  it("combineEstimates 把委外設計、委外認證的預估費用加成一格,狀態重算", () => {
    const cells = estimateByCategory(
      { byCategory: { OUTSOURCING: 5000, CERTIFICATION: 1000 }, appliedByCategory: { OUTSOURCING: 5000 }, unappliedByCategory: {} },
      []
    );
    expect(combineEstimates([cells.OUTSOURCING, cells.CERTIFICATION])).toMatchObject({ total: 6000, applied: 5000, unapplied: 1000, state: "partial" });
    expect(combineEstimates([cells.OUTSOURCING, undefined])).toMatchObject({ total: 5000, state: "in" });
    expect(combineEstimates([undefined, undefined])).toBeUndefined();
  });

  it("各類別表的列:預算與 NRE 都是 D 一列,其餘一類一列,涵蓋所有類別", async () => {
    const { CATEGORY_ROWS, COST_CATEGORIES } = await import("./budget");
    const { NRE_CATEGORY_ROWS, NRE_CATEGORIES } = await import("./nre");
    expect(CATEGORY_ROWS.map((r) => r.label)).toEqual(["I06 研發人力", "I01 樣機製作", "I02 物料設備-測試", "I03 模具與治具", "I04 委外與認證", "I05 出差費用"]);
    expect(CATEGORY_ROWS.flatMap((r) => r.categories).sort()).toEqual([...COST_CATEGORIES].sort());
    expect(NRE_CATEGORY_ROWS.map((r) => r.label)).toEqual(["I06 研發人力", "I01 樣機製作", "I02 物料設備-測試", "I03 模具與治具", "I04 委外與認證", "I05 出差費用"]);
    expect(NRE_CATEGORY_ROWS.flatMap((r) => r.categories).sort()).toEqual([...NRE_CATEGORIES].sort());
  });
});
