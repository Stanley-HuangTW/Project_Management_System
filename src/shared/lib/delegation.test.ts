import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addDelegateError, delegationActive, startDelegationError, viaNameOf } from "./delegation";
import { attributeAudit } from "./impersonation";

describe("delegationActive", () => {
  it("沒填到期日 = 直到取消;到期日當天還有效,隔天失效", () => {
    expect(delegationActive(null, "2026-12-21")).toBe(true);
    expect(delegationActive("2026-12-21", "2026-12-21")).toBe(true);
    expect(delegationActive("2026-12-20", "2026-12-21")).toBe(false);
  });
});

describe("addDelegateError", () => {
  const me = { userId: "u1" };
  it("不能指定自己、不存在的人、過去的到期日、錯誤格式;代操作 / 代理中不能設定", () => {
    expect(addDelegateError(me, "u1", true, null, "2026-12-21")).toMatch(/自己/);
    expect(addDelegateError(me, "u2", false, null, "2026-12-21")).toMatch(/找不到/);
    expect(addDelegateError(me, "u2", true, "2026-12-20", "2026-12-21")).toMatch(/早於今天/);
    expect(addDelegateError(me, "u2", true, "12/25", "2026-12-21")).toMatch(/格式/);
    expect(addDelegateError({ userId: "u1", impersonatorId: "x" }, "u2", true, null, "2026-12-21")).toMatch(/不能設定代理人/);
  });
  it("正常指定回 null", () => {
    expect(addDelegateError(me, "u2", true, null, "2026-12-21")).toBeNull();
    expect(addDelegateError(me, "u2", true, "2026-12-21", "2026-12-21")).toBeNull();
  });
});

describe("startDelegationError", () => {
  const me = { userId: "u2" };
  it("要對方有指定、沒到期、自己不在代操作中", () => {
    expect(startDelegationError(me, "u1", null, "2026-12-21")).toMatch(/沒有指定/);
    expect(startDelegationError(me, "u1", { endDate: "2026-12-20" }, "2026-12-21")).toMatch(/到期/);
    expect(startDelegationError({ userId: "u2", impersonatorId: "a" }, "u1", { endDate: null }, "2026-12-21")).toMatch(/先退出/);
    expect(startDelegationError(me, "u2", { endDate: null }, "2026-12-21")).toMatch(/代理自己/);
    expect(startDelegationError(me, "u1", { endDate: null }, "2026-12-21")).toBeNull();
  });
});

describe("代理人代為操作的紀錄", () => {
  const delegateSession = { userId: "u1", name: "Stanley", impersonatorId: "u2", impersonatorName: "Alan", delegation: true };
  it("稽核紀錄記代理人動手、註記代理人代為操作,並記下被代理的人", () => {
    expect(attributeAudit(delegateSession, "u1", "核准請假")).toEqual({
      actorId: "u2",
      message: "核准請假〔代理人「Alan」代「Stanley」操作〕",
      onBehalfOfId: "u1",
    });
  });
  it("管理者切換視角維持原樣(沒有 onBehalfOfId);不是代操作的人照原樣", () => {
    const admin = { userId: "u1", name: "Stanley", impersonatorId: "a1", impersonatorName: "Admin" };
    expect(attributeAudit(admin, "u1", "x")).toEqual({ actorId: "a1", message: "x〔管理者以「Stanley」的身分操作〕" });
    expect(attributeAudit({ userId: "u1", name: "S" }, "u1", "x")).toEqual({ actorId: "u1", message: "x" });
  });
  it("留言標的代理人名字:只有代理期間才有", () => {
    expect(viaNameOf(delegateSession)).toBe("Alan");
    expect(viaNameOf({ impersonatorName: "Admin" })).toBeNull();
    expect(viaNameOf(null)).toBeNull();
  });
});

describe("代理人不能刪除資料", () => {
  it("專案管理與共用的 deleteXxx / purgeXxx 動作開頭都有 blockDeleteWhenDelegating", () => {
    const missing: string[] = [];
    for (const dir of ["src/lib/actions", "src/shared/actions"]) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
        const source = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
        for (const m of source.matchAll(/^export async function ((?:delete|purge)\w*)\(/gm)) {
          const body = source.slice(m.index!, m.index! + 900);
          if (!body.includes("blockDeleteWhenDelegating()")) missing.push(`${file}:${m[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
