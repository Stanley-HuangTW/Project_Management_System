import { describe, expect, it } from "vitest";
import { postLoginPath, systemAccess } from "./systemAccess";

const base = { role: "MEMBER" as const, pmAccess: false, issueRole: null, expenseAccess: false, materialsRole: null };

describe("物料採購系統的進入權限", () => {
  it("materialsRole 有值才能進;null 不能進;管理者一律可進", () => {
    expect(systemAccess({ ...base, materialsRole: "REQUESTER" }).materials).toBe(true);
    expect(systemAccess({ ...base, materialsRole: null }).materials).toBe(false);
    expect(systemAccess({ ...base, role: "ADMIN" }).materials).toBe(true);
  });
  it("預設組合(專案管理 + 費用申請 + 物料)照舊直接進看板", () => {
    expect(postLoginPath(systemAccess({ ...base, pmAccess: true, expenseAccess: true, materialsRole: "REQUESTER" }))).toBe("/boards");
  });
  it("只能進物料採購系統的人直接進 /materials", () => {
    expect(postLoginPath(systemAccess({ ...base, materialsRole: "BUYER" }))).toBe("/materials");
  });
  it("費用申請 + 物料採購(沒有專案管理)看選擇頁;ISSUE TRACKER + 物料採購也看選擇頁", () => {
    expect(postLoginPath(systemAccess({ ...base, expenseAccess: true, materialsRole: "REQUESTER" }))).toBe("/select-system");
    expect(postLoginPath(systemAccess({ ...base, issueRole: "REPORTER", materialsRole: "REQUESTER" }))).toBe("/select-system");
  });
  it("什麼都沒有看無權限頁", () => {
    expect(postLoginPath(systemAccess(base))).toBe("/no-access");
  });
});
