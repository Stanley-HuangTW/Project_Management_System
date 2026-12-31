import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { signerWithVia } from "./expense";

describe("代理人(費用申請)", () => {
  it("代簽的簽核人後面註記代理人,本人簽的照舊", () => {
    expect(signerWithVia("陳總經理", "王代理")).toBe("陳總經理(代理人 王代理 代簽)");
    expect(signerWithVia("陳總經理", null)).toBe("陳總經理");
    expect(signerWithVia(null, null)).toBe("—");
  });

  it("費用申請的刪除類動作(deleteXxx、purgeXxx)開頭都擋下代理人", () => {
    const dir = "src/systems/expense/actions";
    const missing: string[] = [];
    let found = 0;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const source = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
      for (const m of source.matchAll(/^export async function ((?:delete|purge)\w*)\(/gm)) {
        found++;
        if (!source.slice(m.index!, m.index! + 600).includes("blockDeleteWhenDelegating()")) missing.push(`${file}:${m[1]}`);
      }
    }
    expect(found).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it("簽核、核銷再次同意的決定動作都有記代理人(viaName)", () => {
    const expense = readFileSync("src/systems/expense/actions/expense.ts", "utf8");
    const budget = readFileSync("src/systems/expense/actions/expenseBudget.ts", "utf8");
    // 關卡本身與簽核歷程兩邊都要記。
    expect(expense).toMatch(/expenseApprovalStep\.update\(\{\s*where: \{ id: step\.id \},\s*data: \{[^}]*viaName: viaNameOf\(session\)/);
    expect(expense).toMatch(/recordSignEvent\([^)]*\{ requestId: id \}, \{[\s\S]*?viaName: viaNameOf\(session\)/);
    expect(expense).toContain("settleViaName: viaNameOf(session)");
    expect(budget).toContain("viaName: viaNameOf(session)");
  });
});
