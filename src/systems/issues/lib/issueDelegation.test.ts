import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const session = vi.hoisted(() => ({ current: null as null | { delegation?: boolean; impersonatorName?: string }, fail: false }));
vi.mock("@/shared/lib/session", () => ({
  getSession: async () => {
    if (session.fail) throw new Error("outside a request scope");
    return session.current;
  },
}));
import { currentViaName } from "./issueVia";

const DIR = "src/systems/issues/actions";
const sources = () => readdirSync(DIR).filter((f) => f.endsWith(".ts")).map((f) => ({ f, s: readFileSync(join(DIR, f), "utf8").replace(/\r\n/g, "\n") }));

describe("代理人(ISSUE TRACKER)", () => {
  it("代理期間回代理人的名字,本人、沒有登入狀態、排程(沒有 request)都是 null", async () => {
    session.current = { delegation: true, impersonatorName: "王代理" };
    expect(await currentViaName()).toBe("王代理");
    session.current = { delegation: false, impersonatorName: "管理者" }; // 管理者切換使用者視角不算代理
    expect(await currentViaName()).toBeNull();
    session.current = null;
    expect(await currentViaName()).toBeNull();
    session.fail = true;
    expect(await currentViaName()).toBeNull();
    session.fail = false;
  });

  it("刪除類動作(deleteXxx、purgeXxx)開頭都擋下代理人", () => {
    const missing: string[] = [];
    let found = 0;
    for (const { f, s } of sources()) {
      for (const m of s.matchAll(/^export async function ((?:delete|purge)\w*)\(/gm)) {
        found++;
        if (!s.slice(m.index!, m.index! + 400).includes("blockDeleteWhenDelegating()")) missing.push(`${f}:${m[1]}`);
      }
    }
    expect(found).toBeGreaterThanOrEqual(5);
    expect(missing).toEqual([]);
  });

  it("有作者的案件紀錄、簽核的決定與申請都有記代理人(viaName)", () => {
    const bad: string[] = [];
    for (const { f, s } of sources()) {
      // 每一個 issueLog.create:資料物件裡有 authorId: userId / signerId 的,都要有 viaName
      for (const m of s.matchAll(/issueLog\.create\(\{[\s\S]*?\}\s*\}\)/g)) {
        if (/authorId: (userId|signerId)/.test(m[0]) && !m[0].includes("viaName")) bad.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
    const approvals = readFileSync(join(DIR, "issueApprovals.ts"), "utf8");
    expect(approvals).toMatch(/issueApprovalStep\.updateMany\([\s\S]*?viaName/);
    expect(approvals).toContain("viaName: via,"); // 申請單的申請人
  });
});
