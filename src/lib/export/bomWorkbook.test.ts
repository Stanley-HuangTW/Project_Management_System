import { LOGO_ROWS as T } from "@/shared/lib/xlsxLogo";
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { buildBomWorkbook, parseBomWorkbook, SHEET_NAME, type BomWorkbookBlock } from "./bomWorkbook";
import { summariseBom, type BomLineInput } from "@/lib/bom";

/**
 * 匯出再匯入要拿回同一棵樹。跟人力表、樣機計畫那兩份 Excel 一樣,測的是
 * 往返,不是「有沒有產生檔案」。
 */

function block(product: string, phaseName: string, lines: BomLineInput[]): BomWorkbookBlock {
  return { product, phaseName, nodes: summariseBom(lines).nodes };
}

const m3EfsLines: BomLineInput[] = [
  {
    id: "mod",
    parentId: null,
    name: "主機板",
    vendor: "佳士達",
    partNumber: "PCB-001",
    qty: 1,
    unitPrice: 0,
    currency: "TWD",
    fxRate: 1,
    note: "",
    deliveryDate: null,
    order: 1,
  },
  {
    id: "mcu",
    parentId: "mod",
    name: "MCU 晶片",
    vendor: "TI",
    partNumber: "MSP430",
    qty: 2,
    unitPrice: 5,
    currency: "USD",
    fxRate: 32,
    note: "長供期",
    deliveryDate: "2026-11-01",
    order: 1,
  },
  {
    id: "screw",
    parentId: null,
    name: "螺絲 M3x8",
    vendor: "",
    partNumber: "",
    qty: 4,
    unitPrice: 0.5,
    currency: "TWD",
    fxRate: 1,
    note: "",
    deliveryDate: null,
    order: 2,
  },
];

function build(blocks: BomWorkbookBlock[]) {
  return buildBomWorkbook({ boardName: "M3專案", blocks });
}

async function open(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  // @ts-expect-error - exceljs 帶著自己那份舊的 @types/node
  await wb.xlsx.load(buffer);
  return wb.worksheets[0];
}

describe("樣機 BOM Excel 往返", () => {
  it("匯出再匯入,樹狀結構、單價、備註都一樣", async () => {
    const parsed = await parseBomWorkbook(await build([block("M3", "EFS", m3EfsLines)]));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.blocks).toHaveLength(1);

    const { product, phaseName, rows } = parsed.blocks[0];
    expect(product).toBe("M3");
    expect(phaseName).toBe("EFS");
    expect(rows.map((r) => r.name)).toEqual(["主機板", "MCU 晶片", "螺絲 M3x8"]);
    expect(rows[0].parentIndex).toBeNull();
    expect(rows[1]).toMatchObject({
      parentIndex: 0,
      vendor: "TI",
      partNumber: "MSP430",
      qty: 2,
      unitPrice: 5,
      currency: "USD",
      fxRate: 32,
      note: "長供期",
      deliveryDate: "2026-11-01",
    });
    expect(rows[2].parentIndex).toBeNull();
  });

  it("最後一行的操作說明不會被讀成一筆多出來的資料", async () => {
    // 迴歸測試:樣機計畫的 Excel 曾經因為小計/空白列沒有真的結束區塊,把
    // 最後那行操作說明讀成一筆假資料。這裡確認 BOM 的匯出檔案不會重蹈
    // 覆轍——匯出檔案最下面一定有這行說明,只有 1 個區塊、1 列才是對的。
    const parsed = await parseBomWorkbook(await build([block("M3", "EFS", m3EfsLines)]));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0].rows).toHaveLength(3);
  });

  it("還原出來的樹算出跟原本一樣的單台價格", async () => {
    const parsed = await parseBomWorkbook(await build([block("M3", "EFS", m3EfsLines)]));
    const rows = parsed.blocks[0].rows;
    const asInput: BomLineInput[] = rows.map((r, i) => ({
      id: String(i),
      parentId: r.parentIndex === null ? null : String(r.parentIndex),
      name: r.name,
      vendor: r.vendor,
      partNumber: r.partNumber,
      qty: r.qty,
      unitPrice: r.unitPrice,
      currency: r.currency,
      fxRate: r.fxRate,
      note: r.note,
      deliveryDate: r.deliveryDate,
      order: i,
    }));
    // 原本:MCU 2*5*32=320,主機板(子集)=320;螺絲 4*0.5=2。單台 = 322。
    expect(summariseBom(asInput).unitCostTwd).toBe(322);
  });

  it("兩個(產品,階段)各自一個區塊", async () => {
    const parsed = await parseBomWorkbook(
      await build([
        block("M3", "EFS", m3EfsLines),
        block("充電站", "EVT", [
          {
            id: "a",
            parentId: null,
            name: "外殼",
            vendor: "",
            partNumber: "",
            qty: 1,
            unitPrice: 200,
            currency: "TWD",
            fxRate: 1,
            note: "",
            deliveryDate: null,
            order: 1,
          },
        ]),
      ])
    );
    expect(parsed.blocks.map((b) => `${b.product}/${b.phaseName}`)).toEqual(["M3/EFS", "充電站/EVT"]);
  });

  it("子集的單價欄位是公式,指到子項目的小計", async () => {
    const ws = await open(await build([block("M3", "EFS", m3EfsLines)]));
    // 第 1 列表頭,第 2 列欄位標題,第 3 列主機板,第 4 列 MCU 晶片。
    const priceFormula = ws.getCell(3 + T, 9).value as { formula?: string };
    expect(priceFormula.formula).toBe(`J${4 + T}`);
    const subtotalFormula = ws.getCell(3 + T, 10).value as { formula?: string };
    expect(subtotalFormula.formula).toBe(`I${3 + T}*E${3 + T}`);
  });

  it("零件的單價欄位是公式,單價 × 匯率", async () => {
    const ws = await open(await build([block("M3", "EFS", m3EfsLines)]));
    const priceFormula = ws.getCell(4 + T, 9).value as { formula?: string };
    expect(priceFormula.formula).toBe(`F${4 + T}*H${4 + T}`);
  });

  it("區塊表頭寫「BOM: 產品」,階段名稱在 B 欄", async () => {
    const ws = await open(await build([block("M3", "EFS", m3EfsLines)]));
    expect(ws.getCell(1 + T, 1).value).toBe("BOM: M3");
    expect(ws.getCell(1 + T, 2).value).toBe("EFS");
  });

  it("在 Excel 裡改階層,退回上一層再往下,重新對回正確的上層", async () => {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - 同上
    await wb.xlsx.load(await build([block("M3", "EFS", m3EfsLines)]));
    const ws = wb.worksheets[0];
    // 把螺絲(原本第 5 列,最上層)改成主機板的子項目(階層 1)。
    ws.getCell(5 + T, 1).value = 1;
    // @ts-expect-error - 同上
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as Buffer);
    const rows = parsed.blocks[0].rows;
    expect(rows[2].name).toBe("螺絲 M3x8");
    expect(rows[2].parentIndex).toBe(0);
  });

  it("數量填 0 的那一列照收(不計入總價)", async () => {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - 同上
    await wb.xlsx.load(await build([block("M3", "EFS", m3EfsLines)]));
    wb.worksheets[0].getCell(5 + T, 5).value = 0; // 螺絲的數量
    // @ts-expect-error - 同上
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as Buffer);
    expect(parsed.blocks[0].rows.map((r) => r.name)).toContain("螺絲 M3x8");
    expect(parsed.blocks[0].rows.find((r) => r.name === "螺絲 M3x8")!.qty).toBe(0);
  });

  it("數量是負的那一列略過,其他列照收", async () => {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - 同上
    await wb.xlsx.load(await build([block("M3", "EFS", m3EfsLines)]));
    const ws = wb.worksheets[0];
    ws.getCell(5 + T, 5).value = -1; // 螺絲的數量
    // @ts-expect-error - 同上
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as Buffer);
    expect(parsed.blocks[0].rows.map((r) => r.name)).toEqual(["主機板", "MCU 晶片"]);
    expect(parsed.warnings.join()).toContain("螺絲 M3x8");
  });

  it("幣別看不懂的那一列略過,並且講明是哪一筆", async () => {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - 同上
    await wb.xlsx.load(await build([block("M3", "EFS", m3EfsLines)]));
    const ws = wb.worksheets[0];
    ws.getCell(4 + T, 7).value = "美金"; // MCU 晶片的幣別
    // @ts-expect-error - 同上
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as Buffer);
    expect(parsed.blocks[0].rows.map((r) => r.name)).toEqual(["主機板", "螺絲 M3x8"]);
    expect(parsed.warnings.join()).toContain("MCU 晶片");
  });

  it("完全空白的一列結束這個區塊,不會把後面的雜訊讀成同一棵樹", async () => {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - 同上
    await wb.xlsx.load(await build([block("M3", "EFS", m3EfsLines)]));
    const ws = wb.worksheets[0];
    // 在區塊中間(第 4 列, MCU 晶片)插入一列完全空白。
    ws.spliceRows(4 + T, 0, []);
    // @ts-expect-error - 同上
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as Buffer);
    // 區塊在空白列那裡就結束了,只收到「主機板」。
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0].rows.map((r) => r.name)).toEqual(["主機板"]);
  });

  it("不是匯出來的檔案就明白拒絕,而不是收進一張空表", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("隨便一張表").getCell(1, 1).value = "hello";
    // @ts-expect-error - 同上
    const buffer = (await wb.xlsx.writeBuffer()) as Buffer;
    await expect(parseBomWorkbook(buffer)).rejects.toThrow("BOM: ");
  });

  it("沒有任何 BOM 時,匯出的檔案有格式範例可以照著填", async () => {
    const ws = await open(await build([]));
    const text = String(ws.getCell(1 + T, 1).value ?? "");
    expect(text).toContain("BOM: 產品名稱");
  });
});

describe("自訂欄位(第 13 欄起)", () => {
  const custom = [
    { id: "c_status01", name: "驗證狀態", type: "SELECT" as const },
    { id: "c_buyer001", name: "採購負責人", type: "PERSON" as const },
    { id: "c_qty00001", name: "採購量", type: "NUMBER" as const },
    { id: "c_ok000001", name: "已簽核", type: "CHECKBOX" as const },
  ];
  const lines: BomLineInput[] = m3EfsLines.map((l) =>
    l.id === "mod"
      ? { ...l, extra: { c_status01: "已送樣", c_buyer001: "u1", c_qty00001: 500, c_ok000001: true } }
      : l.id === "mcu"
        ? { ...l, extra: { c_status01: "通過" } }
        : l
  );

  it("匯出:固定 12 欄後面接自訂欄位,標題是欄位名稱;人員寫姓名、勾選寫「是」、數字還是數字", async () => {
    const ws = await open(await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", lines)], customColumns: custom, userNames: new Map([["u1", "王小明"]]) }));
    const titles = ws.getRow(2 + T).values as unknown[];
    expect(titles.slice(13)).toEqual(["驗證狀態", "採購負責人", "採購量", "已簽核"]);
    // 主機板是第一個資料列(第 3 列)
    const mod = ws.getRow(3 + T);
    expect(mod.getCell(13).value).toBe("已送樣");
    expect(mod.getCell(14).value).toBe("王小明");
    expect(mod.getCell(15).value).toBe(500);
    expect(mod.getCell(16).value).toBe("是");
    expect(ws.getRow(4 + T).getCell(13).value).toBe("通過"); // 子項目 MCU
    expect(ws.getRow(4 + T).getCell(14).value).toBe(""); // 沒填的是空白
    expect(ws.getRow(4 + T).getCell(16).value).toBe("");
  });

  it("匯出再匯入:標題與每一列的文字都帶回來(欄位代號對應由呼叫端依標題做)", async () => {
    const buffer = await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", lines)], customColumns: custom, userNames: new Map([["u1", "王小明"]]) });
    const parsed = await parseBomWorkbook(buffer);
    expect(parsed.blocks[0].extraHeaders).toEqual(["驗證狀態", "採購負責人", "採購量", "已簽核"]);
    const [mod, mcu, screw] = parsed.blocks[0].rows;
    expect(mod.extra).toEqual({ 驗證狀態: "已送樣", 採購負責人: "王小明", 採購量: "500", 已簽核: "是" });
    expect(mcu.extra).toEqual({ 驗證狀態: "通過", 採購負責人: "", 採購量: "", 已簽核: "" });
    expect(screw.extra).toEqual({ 驗證狀態: "", 採購負責人: "", 採購量: "", 已簽核: "" });
    // 固定欄位沒被動到
    expect(mcu).toMatchObject({ name: "MCU 晶片", vendor: "TI", qty: 2, unitPrice: 5, currency: "USD", fxRate: 32, deliveryDate: "2026-11-01" });
  });

  it("以前匯出的檔案(只有固定 12 欄)照樣匯得進來:沒有自訂欄位標題、列上也沒有 extra", async () => {
    const parsed = await parseBomWorkbook(await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", m3EfsLines)] }));
    expect(parsed.blocks[0].extraHeaders).toEqual([]);
    expect(parsed.blocks[0].rows.every((r) => r.extra === undefined)).toBe(true);
  });

  it("沒有自訂欄位的看板匯出:跟以前一樣只有 12 欄標題", async () => {
    const ws = await open(await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", m3EfsLines)] }));
    expect((ws.getRow(2 + T).values as unknown[]).slice(1)).toHaveLength(12);
  });

  it("在 Excel 裡手打的日期(儲存格是日期型態)也讀得到", async () => {
    const buffer = await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", lines)], customColumns: [{ id: "c_due00001", name: "到貨日", type: "DATE" }] });
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - exceljs 帶著自己那份舊的 @types/node
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    ws.getRow(3 + T).getCell(13).value = new Date(Date.UTC(2026, 10, 30)); // 儲存格是真的日期,不是文字
    const parsed = await parseBomWorkbook((await wb.xlsx.writeBuffer()) as unknown as Buffer);
    expect(parsed.blocks[0].rows[0].extra).toEqual({ 到貨日: "2026-11-30" });
  });
});

describe("Excel 格子裡的照片", () => {
  const RED = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

  async function withPictures(place: { name: string; col?: number }[]) {
    const lines: BomLineInput[] = m3EfsLines.map((l) => ({ ...l }));
    const buffer = await buildBomWorkbook({
      boardName: "M3專案",
      blocks: [block("M3", "EFS", lines)],
      customColumns: [{ id: "c_pic00001", name: "PICTURE", type: "FILE" }],
    });
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - exceljs 的 Buffer 型別衝突
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    const image = wb.addImage({ buffer: RED as unknown as ExcelJS.Buffer, extension: "png" });
    // 找到每個名稱所在的列,把圖片放在第 13 欄(第一個自訂欄位 = PICTURE)
    for (const p of place) {
      let rowNumber = 0;
      ws.eachRow((row, n) => {
        if (row.getCell(2).value === p.name) rowNumber = n;
      });
      expect(rowNumber).toBeGreaterThan(0);
      ws.addImage(image, { tl: { col: (p.col ?? 13) - 1, row: rowNumber - 1 }, ext: { width: 20, height: 20 } });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  it("圖片放在「檔案附件」欄位的格子上:掛到那一列(用欄位標題對)", async () => {
    const parsed = await parseBomWorkbook(await withPictures([{ name: "MCU 晶片" }, { name: "螺絲 M3x8" }]));
    const rows = parsed.blocks[0].rows;
    const mcu = rows.find((r) => r.name === "MCU 晶片")!;
    const screw = rows.find((r) => r.name === "螺絲 M3x8")!;
    const mod = rows.find((r) => r.name === "主機板")!;
    expect(mcu.pictures?.PICTURE).toHaveLength(1);
    expect(mcu.pictures?.PICTURE[0].ext).toBe("png");
    expect(mcu.pictures?.PICTURE[0].bytes.equals(RED)).toBe(true);
    expect(screw.pictures?.PICTURE).toHaveLength(1);
    expect(mod.pictures).toBeUndefined();
    expect(parsed.pictureCount).toBe(2);
    expect(parsed.warnings).toEqual([]);
  });

  it("圖片不在資料列的自訂欄位上(例如放在第 2 欄):沒有地方存,說一聲", async () => {
    const parsed = await parseBomWorkbook(await withPictures([{ name: "MCU 晶片", col: 2 }]));
    expect(parsed.pictureCount).toBe(0);
    expect(parsed.warnings.join("\n")).toMatch(/1 張圖片不在 BOM 資料列的自訂欄位格子上/);
  });

  it("沒有圖片的檔案:照舊,沒有多餘的警告", async () => {
    const parsed = await parseBomWorkbook(await buildBomWorkbook({ boardName: "M3專案", blocks: [block("M3", "EFS", m3EfsLines)] }));
    expect(parsed.pictureCount).toBe(0);
    expect(parsed.warnings).toEqual([]);
  });
});

describe("匯出:圖片嵌進「檔案附件」欄位的格子", () => {
  const RED = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
  const BLUE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==", "base64");

  const withFiles = (): BomLineInput[] =>
    m3EfsLines.map((l) =>
      l.id === "mcu"
        ? {
            ...l,
            files: {
              c_pic00001: [
                { id: "f-red", fileName: "front.png", size: RED.length },
                { id: "f-blue", fileName: "back.png", size: BLUE.length },
                { id: "f-pdf", fileName: "spec.pdf", size: 100 },
              ],
            },
          }
        : l
    );

  async function exportWith(pictures?: Map<string, { bytes: Buffer; ext: "png" | "jpg" | "gif" | "webp" }>) {
    return buildBomWorkbook({
      boardName: "M3專案",
      blocks: [block("M3", "EFS", withFiles())],
      customColumns: [{ id: "c_pic00001", name: "PICTURE", type: "FILE" }],
      pictures,
    });
  }

  it("圖片嵌進去,匯入再讀回來:同一格、同樣的位元組、順序不變;PDF 只寫檔名", async () => {
    const buffer = await exportWith(
      new Map([
        ["f-red", { bytes: RED, ext: "png" as const }],
        ["f-blue", { bytes: BLUE, ext: "png" as const }],
      ])
    );
    const parsed = await parseBomWorkbook(buffer);
    const mcu = parsed.blocks[0].rows.find((r) => r.name === "MCU 晶片")!;
    const pics = mcu.pictures?.PICTURE ?? [];
    expect(pics).toHaveLength(2);
    expect(pics.map((p) => (p.bytes.equals(RED) ? "red" : p.bytes.equals(BLUE) ? "blue" : "?")).sort()).toEqual(["blue", "red"]);
    expect(parsed.pictureCount).toBe(2);
    expect(parsed.warnings).toEqual([]);

    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - exceljs 的 Buffer 型別衝突
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    let cellText = "";
    ws.eachRow((row) => {
      if (row.getCell(2).value === "MCU 晶片") cellText = String(row.getCell(13).value ?? "");
    });
    expect(cellText).toBe("spec.pdf"); // 圖片不寫檔名,沒嵌的才寫
  });

  it("沒有給圖片:照舊只寫檔名", async () => {
    const parsed = await parseBomWorkbook(await exportWith());
    const mcu = parsed.blocks[0].rows.find((r) => r.name === "MCU 晶片")!;
    expect(mcu.pictures).toBeUndefined();
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - exceljs 的 Buffer 型別衝突
    await wb.xlsx.load(await exportWith());
    let cellText = "";
    wb.worksheets[0].eachRow((row) => {
      if (row.getCell(2).value === "MCU 晶片") cellText = String(row.getCell(13).value ?? "");
    });
    expect(cellText).toBe("front.png、back.png、spec.pdf");
  });
});

describe("每個階段一張工作表、階層用 Excel 群組", () => {
  const phases = ["POC", "EVT1", "EVT2", "DVT", "PVT"];
  const blocks = phases.map((p) => block("PS30", p, m3EfsLines));

  async function sheets(bs: BomWorkbookBlock[]) {
    const wb = new ExcelJS.Workbook();
    // @ts-expect-error - exceljs 的 Buffer 型別衝突
    await wb.xlsx.load(await build(bs));
    return wb;
  }

  it("每個階段一張工作表,名稱就是階段名稱,照傳進來的順序", async () => {
    const wb = await sheets(blocks);
    expect(wb.worksheets.map((w) => w.name)).toEqual(phases);
    for (const ws of wb.worksheets) expect(ws.getCell(1 + T, 1).value).toBe("BOM: PS30");
  });

  it("同一階段的好幾個產品在同一張工作表,一個區塊接一個區塊", async () => {
    const wb = await sheets([block("充電站", "EVT", m3EfsLines), block("機器人", "EVT", m3EfsLines), block("充電站", "DVT", m3EfsLines)]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["EVT", "DVT"]);
    const heads: string[] = [];
    wb.worksheets[0].eachRow((row) => {
      if (String(row.getCell(1).value ?? "").startsWith("BOM: ")) heads.push(String(row.getCell(1).value));
    });
    expect(heads).toEqual(["BOM: 充電站", "BOM: 機器人"]);
  });

  it("工作表名稱:Excel 不允許的符號換掉、超過 31 字截斷、清完同名的加 (2)", async () => {
    const wb = await sheets([block("A", "EVT/1", m3EfsLines), block("A", "EVT?1", m3EfsLines), block("A", "非常長".repeat(15), m3EfsLines)]);
    const names = wb.worksheets.map((w) => w.name);
    expect(names[0]).toBe("EVT_1");
    expect(names[1]).toBe("EVT_1(2)");
    expect(names[2].length).toBeLessThanOrEqual(31);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
  });

  it("階層對應 Excel 的群組層數:0 層不分組、子項目多一層;摘要列在子項目上面", async () => {
    const wb = await sheets([block("M3", "EFS", m3EfsLines)]);
    const ws = wb.worksheets[0];
    // 第 3 列主機板(階層 0)、第 4 列 MCU(階層 1)、第 5 列螺絲(階層 0)
    expect(ws.getRow(3 + T).outlineLevel ?? 0).toBe(0);
    expect(ws.getRow(4 + T).outlineLevel).toBe(1);
    expect(ws.getRow(5 + T).outlineLevel ?? 0).toBe(0);
    expect(ws.properties.outlineLevelRow).toBe(1);
    expect(ws.properties.outlineProperties?.summaryBelow).toBe(false);
  });

  it("很深的階層最多 7 層群組", async () => {
    const deep: BomLineInput[] = Array.from({ length: 10 }, (_, i) => ({
      id: `n${i}`,
      parentId: i === 0 ? null : `n${i - 1}`,
      name: `第 ${i} 層`,
      vendor: "",
      partNumber: "",
      qty: 1,
      unitPrice: i === 9 ? 1 : 0,
      currency: "TWD",
      fxRate: 1,
      note: "",
      deliveryDate: null,
      order: 1,
    }));
    const ws = (await sheets([block("M3", "EFS", deep)])).worksheets[0];
    let max = 0;
    ws.eachRow((row) => (max = Math.max(max, row.outlineLevel ?? 0)));
    expect(max).toBe(7);
  });

  it("匯出再匯入:每一張工作表的區塊都讀回來,順序與階層不變", async () => {
    const parsed = await parseBomWorkbook(await build(blocks));
    expect(parsed.blocks.map((b) => `${b.product}/${b.phaseName}`)).toEqual(phases.map((p) => `PS30/${p}`));
    for (const b of parsed.blocks) expect(b.rows.map((r) => r.name)).toEqual(["主機板", "MCU 晶片", "螺絲 M3x8"]);
    expect(parsed.warnings).toEqual([]);
  });

  it("以前匯出的檔案(全部擠在一張「BOM」工作表)照樣匯得進來", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("BOM");
    ws.getCell(1 + T, 1).value = "BOM: M3";
    ws.getCell(1 + T, 2).value = "EFS";
    ws.getRow(2 + T).values = ["階層", "名稱", "廠商", "型號/料號", "數量", "單價", "幣別", "匯率"];
    ws.getRow(3 + T).values = [0, "主機板", "", "", 1, 10, "TWD", 1];
    const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;
    const parsed = await parseBomWorkbook(buffer);
    expect(parsed.blocks.map((b) => b.phaseName)).toEqual(["EFS"]);
    expect(parsed.blocks[0].rows.map((r) => r.name)).toEqual(["主機板"]);
  });
});
