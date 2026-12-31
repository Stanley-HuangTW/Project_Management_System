import { describe, expect, it } from "vitest";
import { categoryRowLabel, groupBySubItem, keepGroupsTogether, NO_SUB_ITEM_LABEL } from "./budgetBreakdownGroups";

const row = (label: string, subItem: string | null, subItemOrder: number, group: string | null = null) => ({ group, label, subItem, subItemOrder });

describe("預算浮窗分組", () => {
  it("委外設計、委外認證都叫 I04 委外與認證", () => {
    expect(categoryRowLabel("OUTSOURCING")).toBe("I04 委外與認證");
    expect(categoryRowLabel("CERTIFICATION")).toBe("I04 委外與認證");
  });

  it("依子項分組:照子項順序、同子項相鄰、沒指定的放最後,階段併進名稱", () => {
    const out = groupBySubItem([row("雜項", null, 0), row("CE", "認證費", 2, "EVT"), row("底盤", "委託開發", 1, "POC"), row("FCC", "認證費", 2)]);
    expect(out.map((r) => [r.group, r.label])).toEqual([
      ["委託開發", "POC・底盤"],
      ["認證費", "EVT・CE"],
      ["認證費", "FCC"],
      [NO_SUB_ITEM_LABEL, "雜項"],
    ]);
  });

  it("合併兩個類別的列時,同一階段排在一起", () => {
    const rows = [{ group: "POC" }, { group: "EVT" }, { group: "POC" }].map((r) => ({ ...r, label: "x", detail: null }));
    expect(keepGroupsTogether(rows).map((r) => r.group)).toEqual(["POC", "POC", "EVT"]);
  });

  it("只有手填預算的那一列併進同名的階段組,不會掛在別組下面", () => {
    const rows = [
      { group: "EVT", label: "底盤開發", detail: "由 NRE 報價單帶入" },
      { group: null, label: "EVT", detail: "手動設定" },
    ];
    expect(keepGroupsTogether(rows)).toEqual([rows[0], { group: "EVT", label: "手動設定", detail: null }]);
  });
});
