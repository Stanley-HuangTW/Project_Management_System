import { describe, expect, it } from "vitest";
import { REVIEW_TARGETS, isFinalRiskStatus, isResolvedRiskStatus, isReviewTarget, sortRisks } from "../shared/lib/riskRegister";
import { isWorkingStatus, riskPermissions } from "./riskWorkflow";
import { resolveLocalStatus } from "../shared/lib/mantis";

const actors = { createdById: "c", ownerId: "o", reviewers: [{ userId: "r1", approved: false }] };
const perm = (status: Parameters<typeof riskPermissions>[0]["status"], userId: string) =>
  riskPermissions({ userId, role: "MEMBER", status, actors });

describe("Pending / NAI:跟結案一樣要審核人同意", () => {
  it("審核目標有結案、Pending、NAI;其他狀態不是", () => {
    expect([...REVIEW_TARGETS]).toEqual(["CLOSED", "PENDING", "NAI"]);
    expect(isReviewTarget("NAI")).toBe(true);
    expect(isReviewTarget("OPEN")).toBe(false);
  });
  it("不能由人直接切過去:未處理 / 處理中才是「直接切換」的狀態", () => {
    expect(isWorkingStatus("OPEN")).toBe(true);
    expect(isWorkingStatus("PENDING")).toBe(false);
    expect(isWorkingStatus("NAI")).toBe(false);
  });
  it("NAI 與已結案算已解決;Pending 只是擱置,還算未解決", () => {
    expect(isResolvedRiskStatus("CLOSED")).toBe(true);
    expect(isResolvedRiskStatus("NAI")).toBe(true);
    expect(isResolvedRiskStatus("PENDING")).toBe(false);
    expect(isResolvedRiskStatus("MITIGATING")).toBe(false);
  });
  it("負責人在處理中可以申請;已經是 Pending / NAI 就不能再申請,要先重新開啟", () => {
    expect(perm("MITIGATING", "o").canRequestClosure).toBe(true);
    expect(perm("PENDING", "o").canRequestClosure).toBe(false);
    expect(perm("NAI", "o").canRequestClosure).toBe(false);
  });
  it("Pending / NAI / 已結案 都是「最終狀態」:建立者與審核人可以重新開啟,負責人不行", () => {
    for (const s of ["CLOSED", "PENDING", "NAI"] as const) {
      expect(isFinalRiskStatus(s)).toBe(true);
      expect(perm(s, "c").canReopen).toBe(true);
      expect(perm(s, "r1").canReopen).toBe(true);
      expect(perm(s, "o").canReopen).toBe(false);
    }
    expect(isFinalRiskStatus("MITIGATING")).toBe(false);
  });
  it("待審核時只有還沒同意的審核人能審", () => {
    expect(perm("PENDING_REVIEW", "r1").canReview).toBe(true);
    expect(perm("PENDING_REVIEW", "o").canReview).toBe(false);
  });
  it("NAI 沉到清單最下面,跟已結案一樣", () => {
    const base = { probability: 3, impact: 3, createdAt: "2026-01-01" };
    const sorted = sortRisks([
      { id: "nai", status: "NAI" as const, ...base, probability: 5 },
      { id: "open", status: "OPEN" as const, ...base },
      { id: "pend", status: "PENDING" as const, ...base },
    ]);
    expect(sorted[sorted.length - 1].id).toBe("nai");
  });
});

describe("Mantis 同步不會蓋掉本系統審核通過的 Pending / NAI", () => {
  it("Mantis 還沒結案:維持 Pending / NAI", () => {
    expect(resolveLocalStatus("PENDING", "MITIGATING", 50, undefined)).toBe("PENDING");
    expect(resolveLocalStatus("NAI", "OPEN", 10, undefined)).toBe("NAI");
  });
  it("Mantis 結案了:以 Mantis 為準", () => {
    expect(resolveLocalStatus("PENDING", "CLOSED", 90, undefined)).toBe("CLOSED");
  });
  it("其他狀態照舊", () => {
    expect(resolveLocalStatus("OPEN", "MITIGATING", 50, undefined)).toBe("MITIGATING");
  });
});
