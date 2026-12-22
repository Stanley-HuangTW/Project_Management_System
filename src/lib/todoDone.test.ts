import { describe, expect, it } from "vitest";
import { doneByLabel, doneData } from "./todoDone";

const now = new Date("2026-12-22T05:33:00Z");
const me = { name: "Stanley" };

describe("待辦事項完成紀錄", () => {
  it("切成完成:記時間與人;取消完成:清掉;已完成的再按一次保留原紀錄", () => {
    expect(doneData(true, false, me, now)).toEqual({ done: true, doneAt: now, doneByName: "Stanley" });
    expect(doneData(false, true, me, now)).toEqual({ done: false, doneAt: null, doneByName: null });
    expect(doneData(true, true, me, now)).toEqual({ done: true });
  });

  it("代理人代勾寫清楚;管理者切換視角記管理者", () => {
    expect(doneByLabel({ name: "Stanley", impersonatorName: "Alan", delegation: true })).toBe("Stanley(代理人 Alan 代)");
    expect(doneByLabel({ name: "Stanley", impersonatorName: "Admin" })).toBe("Admin");
  });
});
