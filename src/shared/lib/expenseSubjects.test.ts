import { describe, expect, it } from "vitest";
import { DEFAULT_SUBJECTS, defaultSubjectDefs, joinSubject, normalizeSubjects, splitSubject, subjectKey, subjectKeys } from "./expenseSubjects";

describe("會計科目(shared)", () => {
  it("代碼與名稱拆開 / 合起來互為反向,沒有代碼的只有名稱", () => {
    expect(splitSubject("6313-02 國外旅費-住宿費")).toEqual({ code: "6313-02", name: "國外旅費-住宿費" });
    expect(joinSubject("6360", "材料費")).toBe("6360 材料費");
    expect(splitSubject("委外認證費用")).toEqual({ code: "", name: "委外認證費用" });
  });
  it("預設清單五類都有科目;key 就是「代碼 名稱」;委外認證費用預設記驗證與認證", () => {
    for (const t of ["PROTO", "EQUIPMENT", "TOOLING", "THIRD_PARTY", "TRAVEL"] as const) {
      expect(subjectKeys(defaultSubjectDefs(t))).toEqual(DEFAULT_SUBJECTS[t]);
    }
    expect(defaultSubjectDefs("THIRD_PARTY").find((d) => subjectKey(d) === "委外認證費用")?.category).toBe("CERTIFICATION");
  });
  it("整理:舊的字串存法與新的物件都讀得進來,重複的去掉", () => {
    expect(normalizeSubjects(["6360 材料費", { code: "6360", name: "材料費", note: "x" }, { code: "6326", name: "雜項購置", note: "y", category: "TRAVEL" }]).map(subjectKey)).toEqual(["6360 材料費", "6326 雜項購置"]);
  });
});
