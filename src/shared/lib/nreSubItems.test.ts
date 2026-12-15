import { describe, expect, it } from "vitest";
import { NRE_CATEGORIES_OF_EXPENSE_TYPE, expenseTypeOfNreCategory, nreCategoryFor } from "./nreSubItems";

describe("nreCategoryFor(費用申請類型 + 會計科目 → NRE 類別)", () => {
  it("A、B、C、E 一對一", () => {
    expect(nreCategoryFor("PROTO")).toBe("PROTOTYPE");
    expect(nreCategoryFor("EQUIPMENT")).toBe("EQUIPMENT");
    expect(nreCategoryFor("TOOLING")).toBe("TOOLING");
    expect(nreCategoryFor("TRAVEL")).toBe("TRAVEL");
  });
  it("D 委外與認證:科目記在驗證與認證的是委外認證,其餘(含沒有科目)是委外設計", () => {
    expect(nreCategoryFor("THIRD_PARTY", "CERTIFICATION")).toBe("CERTIFICATION");
    expect(nreCategoryFor("THIRD_PARTY", "OUTSOURCING")).toBe("COMMISSIONED");
    expect(nreCategoryFor("THIRD_PARTY")).toBe("COMMISSIONED");
  });
  it("類別 → 類型互相對得上;研發人力(舊資料)沒有類型", () => {
    for (const [type, categories] of Object.entries(NRE_CATEGORIES_OF_EXPENSE_TYPE)) {
      for (const c of categories) expect(expenseTypeOfNreCategory(c)).toBe(type);
    }
    expect(expenseTypeOfNreCategory("LABOUR")).toBeNull();
  });
});
