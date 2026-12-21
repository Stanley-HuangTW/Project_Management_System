import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildBudgetWorkbook } from "./budgetWorkbook";
import { buildNreWorkbook } from "./nreWorkbook";
import { buildBomWorkbook, parseBomWorkbook } from "./bomWorkbook";
import { buildProtoWorkbook } from "./protoWorkbook";
import { buildBomDiffWorkbook } from "./bomDiffWorkbook";
import { LOGO_ROWS, isLogoPicture } from "@/shared/lib/xlsxLogo";
import { LOGO_PNG_BASE64 } from "@/shared/lib/xlsxLogoData";

async function load(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  // @ts-expect-error - exceljs 的 Buffer 型別衝突
  await wb.xlsx.load(buffer);
  return wb;
}

describe("Excel 匯出的 LOGO", () => {
  it("LOGO 檔是 PNG", () => {
    expect(Buffer.from(LOGO_PNG_BASE64, "base64").subarray(1, 4).toString("latin1")).toBe("PNG");
  });

  it("預算匯出:每一張表左上角一張 LOGO,第 1 列拉高、標題縮排,其他列的位置不動", async () => {
    const wb = await load(
      await buildBudgetWorkbook({
        boardName: "P",
        scopeLabel: "整個專案",
        exportedOn: "2026-12-21",
        sheets: [
          { name: "甲", title: "甲表", columns: [{ header: "a" }, { header: "b", kind: "money" }], rows: [["x", 1]] },
          { name: "乙", title: "乙表", columns: [{ header: "a" }], rows: [["y"]] },
        ],
      })
    );
    for (const ws of wb.worksheets) {
      expect(ws.getImages()).toHaveLength(1);
      expect(ws.getImages()[0].range.tl.nativeRow).toBe(0);
      expect(ws.getImages()[0].range.tl.nativeCol).toBe(0);
      expect(ws.getRow(1).height).toBeGreaterThan(30);
      expect(ws.getCell(1, 1).alignment?.indent).toBeGreaterThan(10);
      expect(ws.getCell(4, 1).value).toBe("a"); // 表頭仍在第 4 列
    }
  });

  it("NRE 匯出有 LOGO,標題與區塊位置不動", async () => {
    const wb = await load(await buildNreWorkbook({ boardName: "P", phaseName: "POC", exportedOn: "2026-12-21", lines: [] }));
    expect(wb.worksheets[0].getImages()).toHaveLength(1);
    expect(String(wb.worksheets[0].getCell(1, 1).value)).toContain("NRE 報價單");
  });

  it("BOM / 樣機計畫 / BOM 比較:內容整個往下排,LOGO 在空出來的列", async () => {
    const bom = await load(await buildBomWorkbook({ boardName: "P", blocks: [] }));
    expect(bom.worksheets[0].getImages()).toHaveLength(1);
    expect(String(bom.worksheets[0].getCell(1 + LOGO_ROWS, 1).value)).toContain("還沒有任何 BOM");
    const proto = await load(await buildProtoWorkbook({ boardName: "P", phases: [], summary: { products: [], byPhase: [], total: 0 } as never }));
    expect(proto.worksheets[0].getImages()).toHaveLength(1);
    const diff = await load(
      await buildBomDiffWorkbook({
        boardName: "P",
        baseLabel: "a",
        targetLabel: "b",
        diff: { rows: [], counts: { added: 0, removed: 0, changed: 0 }, baseUnitCostTwd: 0, targetUnitCostTwd: 0 } as never,
      })
    );
    expect(diff.worksheets[0].getImages()).toHaveLength(1);
    expect(diff.worksheets[0].getCell(1 + LOGO_ROWS, 1).value).toBe("看板");
  });

  it("匯入 BOM 時,自己放的 LOGO 不會被當成「沒對到格子的圖片」", async () => {
    const parsed = await parseBomWorkbook(await buildBomWorkbook({ boardName: "P", blocks: [{ product: "M3", phaseName: "EFS", nodes: [] }] } as never));
    expect(parsed.warnings.filter((w) => w.includes("張圖片"))).toEqual([]);
    expect(isLogoPicture(Buffer.from(LOGO_PNG_BASE64, "base64"))).toBe(true);
    expect(isLogoPicture(Buffer.from("not a logo"))).toBe(false);
  });
});

describe("列印設定", () => {
  it("預算匯出:頁尾有頁碼,每一頁重複列印 LOGO、標題與表頭(第 1 ~ 4 列)", async () => {
    const wb = await load(
      await buildBudgetWorkbook({ boardName: "P", scopeLabel: "整個專案", exportedOn: "2026-12-21", sheets: [{ name: "甲", title: "甲表", columns: [{ header: "a" }], rows: [["x"]] }] })
    );
    const ws = wb.worksheets[0];
    expect(ws.headerFooter.oddFooter).toContain("第 &P 頁 / 共 &N 頁");
    expect(ws.pageSetup.printTitlesRow).toBe("1:4");
  });

  it("內容往下排的檔案:每一頁重複 LOGO 那幾列", async () => {
    const wb = await load(await buildBomWorkbook({ boardName: "P", blocks: [] }));
    expect(wb.worksheets[0].pageSetup.printTitlesRow).toBe(`1:${LOGO_ROWS}`);
    expect(wb.worksheets[0].headerFooter.oddFooter).toContain("&P");
  });
});
