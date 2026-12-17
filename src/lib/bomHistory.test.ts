import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dayKey, parseSnapshotLines } from "./bomHistory";

describe("parseSnapshotLines", () => {
  it("存起來的 JSON 讀回 BomLineInput;缺的欄位補預設、形狀不對的列略過", () => {
    const lines = parseSnapshotLines([
      { id: "a", parentId: null, name: "主板", vendor: "鴻海", partNumber: "P-1", qty: 2, unitPrice: 100, currency: "TWD", fxRate: 1, note: "", deliveryDate: "8", extra: { c1: "x" }, order: 1 },
      { id: "b", name: "螺絲" },
      { id: 5, name: "壞資料" },
      null,
      "x",
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ id: "a", qty: 2, unitPrice: 100, deliveryDate: "8", extra: { c1: "x" } });
    expect(lines[1]).toMatchObject({ id: "b", parentId: null, vendor: "", qty: 0, currency: "TWD", fxRate: 1, deliveryDate: null, order: 0 });
  });
  it("不是陣列就是空的", () => {
    expect(parseSnapshotLines(null)).toEqual([]);
    expect(parseSnapshotLines({})).toEqual([]);
  });
});

describe("dayKey", () => {
  it("每天一份:同一天同一個代號", () => {
    expect(dayKey("2026-12-17")).toBe("day:2026-12-17");
  });
});

/**
 * 每一個會改 BomLine 的動作,都要在動手之前留今天的快照(recordBomDay),不然那一天的「開始時」就是錯的(已經被改過了)。
 * 這裡掃原始碼:有直接寫 BomLine 的函式,函式裡一定要有 recordBomDay(批次動作靠 loadSelected,它裡面會留);
 * 例外(目標一定是空的 BOM,沒東西可留)要在這裡明講。
 */
describe("BOM 的每個修改動作都有留每日快照", () => {
  const FILES = ["bom.ts", "bomBulk.ts", "bomCellPaste.ts", "bomExcel.ts"];
  /** 目標是空的 BOM(複製 / 新建),動手之前沒有東西可留;之後第一次修改時才會留到那時的樣子。 */
  const ALLOW = new Set([
    "bom.ts:copyBomTree",
    // 改名只是換產品名稱(歷史跟著改名,見 renameProduct 裡的 bomSnapshot.updateMany),內容沒變。
    "bom.ts:renameProduct",
    // 整個產品刪掉,它的歷史也一起刪(bomSnapshot.deleteMany),沒有東西需要留。
    "bom.ts:deleteProduct",
  ]);
  const WRITE = /(?:prisma|tx)\.bomLine\.(?:create|createMany|update|updateMany|delete|deleteMany|upsert)\(/;

  for (const file of FILES) {
    it(file, () => {
      const source = readFileSync(`src/lib/actions/${file}`, "utf8");
      const chunks = source.split(/^(?=(?:export )?async function )/m);
      const missing: string[] = [];
      for (const chunk of chunks) {
        const name = /^(?:export )?async function (\w+)/.exec(chunk)?.[1];
        if (!name || !WRITE.test(chunk)) continue;
        if (chunk.includes("recordBomDay(") || chunk.includes("loadSelected(")) continue;
        if (ALLOW.has(`${file}:${name}`)) continue;
        missing.push(name);
      }
      expect(missing).toEqual([]);
    });
  }
});
