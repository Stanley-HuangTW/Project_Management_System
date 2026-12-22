import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addDelegateError, delegationActive, delegationStatus, periodLabel, startDelegationError, taipeiStamp, viaNameOf } from "./delegation";
import { attributeAudit } from "./impersonation";

const NOW = "2026-12-22T14:00";
const open = { startAt: null, endAt: null };

describe("代理起訖", () => {
  it("沒填那一端 = 不限;起訖當下那一分鐘都算有效", () => {
    expect(delegationStatus(open, NOW)).toBe("active");
    expect(delegationStatus({ startAt: NOW, endAt: NOW }, NOW)).toBe("active");
    expect(delegationStatus({ startAt: "2026-12-22T14:01", endAt: null }, NOW)).toBe("pending");
    expect(delegationStatus({ startAt: null, endAt: "2026-12-22T13:59" }, NOW)).toBe("expired");
    expect(delegationActive({ startAt: "2026-12-25T09:00", endAt: "2026-12-31T18:00" }, "2026-12-28T00:00")).toBe(true);
  });

  it("台北時間的現在:UTC 加 8 小時", () => {
    expect(taipeiStamp(new Date("2026-12-22T16:30:00Z"))).toBe("2026-12-23T00:30");
  });

  it("畫面上的期間說明", () => {
    expect(periodLabel(open)).toBe("不限期間");
    expect(periodLabel({ startAt: "2026-12-25T09:00", endAt: null })).toBe("2026-12-25 09:00 起 ~ 直到取消");
    expect(periodLabel({ startAt: null, endAt: "2026-12-31T18:00" })).toBe("即日起 ~ 2026-12-31 18:00 止");
  });
});

describe("addDelegateError", () => {
  const me = { userId: "u1" };
  it("不能指定自己、不存在的人、過去的結束時間、結束早於開始、錯誤格式;代操作 / 代理中不能設定", () => {
    expect(addDelegateError(me, "u1", true, open, NOW)).toMatch(/自己/);
    expect(addDelegateError(me, "u2", false, open, NOW)).toMatch(/找不到/);
    expect(addDelegateError(me, "u2", true, { startAt: null, endAt: NOW }, NOW)).toMatch(/晚於現在/);
    expect(addDelegateError(me, "u2", true, { startAt: "2026-12-30T09:00", endAt: "2026-12-29T09:00" }, NOW)).toMatch(/晚於開始/);
    expect(addDelegateError(me, "u2", true, { startAt: "12/25", endAt: null }, NOW)).toMatch(/格式/);
    expect(addDelegateError({ userId: "u1", impersonatorId: "x" }, "u2", true, open, NOW)).toMatch(/不能設定代理人/);
  });
  it("正常指定回 null(開始時間可以是未來或過去)", () => {
    expect(addDelegateError(me, "u2", true, open, NOW)).toBeNull();
    expect(addDelegateError(me, "u2", true, { startAt: "2026-12-20T09:00", endAt: "2026-12-31T18:00" }, NOW)).toBeNull();
  });
});

describe("startDelegationError", () => {
  const me = { userId: "u2" };
  it("要對方有指定、在期間內、自己不在代操作中", () => {
    expect(startDelegationError(me, "u1", null, NOW)).toMatch(/沒有指定/);
    expect(startDelegationError(me, "u1", { startAt: null, endAt: "2026-12-21T23:59" }, NOW)).toMatch(/結束/);
    expect(startDelegationError(me, "u1", { startAt: "2026-12-25T09:00", endAt: null }, NOW)).toMatch(/2026-12-25 09:00 起/);
    expect(startDelegationError({ userId: "u2", impersonatorId: "a" }, "u1", open, NOW)).toMatch(/先退出/);
    expect(startDelegationError(me, "u2", open, NOW)).toMatch(/代理自己/);
    expect(startDelegationError(me, "u1", open, NOW)).toBeNull();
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
