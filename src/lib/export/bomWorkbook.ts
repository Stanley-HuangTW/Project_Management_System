import { LOGO_ROWS, addLogoWithReservedRows, isLogoPicture } from "@/shared/lib/xlsxLogo";
import ExcelJS from "exceljs";
import { reconstructBomTree, type BomNode, type IndentedBomLine, type RootedBomLine } from "@/lib/bom";
import type { BomColumnType } from "@/lib/bomColumns";
import { assertSafeXlsx } from "@/shared/lib/xlsxGuard";
import { extractPictures, type PictureExt, type SheetPicture } from "@/lib/export/xlsxPictures";
import { fitInBox, imageSize } from "@/lib/export/imageSize";

/** 一次匯入最多幾列 BOM(所有區塊加起來)。一份 BOM 通常幾十到幾百列;再大,載入與運算都會拖垮伺服器。 */
export const MAX_BOM_IMPORT_ROWS = 5000;

/**
 * 樣機 BOM 的 Excel 往返。
 *
 * 一個(產品,階段)一個區塊,跟樣機計畫、人力表同一個道理。區塊裡的樹狀
 * 結構用「階層」欄表示,不是隱藏 id——Excel 裡沒有「這列的上層是哪一列」
 * 這種天然的東西,而且新增一整棵子樹時,使用者也不會知道還沒建出來的
 * 上層的資料庫 id。縮排是大家已經會的寫法,階層數字往下一層加一,程式
 * 自己找最近的上一層對回去(reconstructBomTree,在 bom.ts,純函式測過)。
 *
 * 「單價(台幣)」「小計(台幣)」是公式:子集的單價是底下子項目的小計加起來,
 * 寫成公式而不是算好的數字,在 Excel 裡改一顆零件的單價,上面所有祖先的
 * 小計都會跟著動。
 *
 * 看板的自訂欄位接在固定的 12 欄後面(第 13 欄起,標題就是欄位名稱,照看板設定的順序):以前匯出的檔案沒有這幾欄,
 * 照樣匯得進來;匯入時靠標題對欄位,標題對不上的欄略過。
 *
 * 匯入是整個區塊換掉,不是逐列比對:一棵樹的形狀變了(插了一層、搬了
 * 位置),要它去猜哪一列對應哪一列只會猜錯。所以匯入時這個(產品,階段)
 * 原本的 BOM 整個刪掉,照 Excel 裡的內容重建。
 */

export const SHEET_NAME = "BOM";
const BLOCK_PREFIX = "BOM: ";
const COLUMN_HEADERS = [
  "階層",
  "名稱",
  "廠商",
  "型號/料號",
  "數量",
  "單價",
  "幣別",
  "匯率",
  "單價(台幣)",
  "小計(台幣)",
  "備註",
  "交期",
];
/** 固定欄位的數量;自訂欄位從下一欄開始。 */
const FIXED_COLUMNS = COLUMN_HEADERS.length;
const [DEPTH_COL, NAME_COL, VENDOR_COL, PART_COL, QTY_COL, PRICE_COL, CCY_COL, FX_COL, , , NOTE_COL, DELIVERY_COL] =
  COLUMN_HEADERS.map((_, i) => i + 1);

export type BomWorkbookBlock = { product: string; phaseName: string; nodes: BomNode[] };

export type BomWorkbookCustomColumn = { id: string; name: string; type: BomColumnType };

export type BomWorkbookInput = {
  boardName: string;
  blocks: BomWorkbookBlock[];
  /** 看板的自訂欄位,照設定的順序;沒有就只有固定的 12 欄。 */
  customColumns?: BomWorkbookCustomColumn[];
  /** 「人員」欄位寫姓名不寫代號:使用者代號 → 姓名。 */
  userNames?: Map<string, string>;
  /** 要嵌進「檔案附件」欄位格子的圖片:附件編號 → 圖片。沒給(或這個附件不在裡面)的附件只寫檔名。 */
  pictures?: Map<string, EmbeddedPicture>;
};

/** 嵌進 Excel 的圖片。webp 以外才嵌得進去(exceljs 只支援 png / jpg / gif),其他格式只寫檔名。 */
export type EmbeddedPicture = { bytes: Buffer; ext: PictureExt };
export const EMBEDDABLE_EXT: PictureExt[] = ["png", "jpg", "gif"];

/** 格子裡每張圖片放進的方框(像素)、與同一格圖片之間的間距、一格最多嵌幾張(再多的寫檔名)。 */
const PIC_BOX = 56;
const PIC_GAP = 4;
export const MAX_EMBEDDED_PER_CELL = 6;

type PictureContext = {
  wb: ExcelJS.Workbook;
  pictures: Map<string, EmbeddedPicture>;
};

export type ParsedBomBlock = {
  product: string;
  phaseName: string;
  rows: RootedBomLine[];
  /** 這個區塊的欄位標題列裡,第 13 欄起的自訂欄位標題(照欄的順序)。 */
  extraHeaders: string[];
};

export type ParsedBomWorkbook = {
  blocks: ParsedBomBlock[];
  warnings: string[];
  /** 對得到 BOM 列、等著存成檔案附件的圖片張數(列裡的 pictures 加起來)。 */
  pictureCount: number;
};

function numberOf(value: ExcelJS.CellValue): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof value === "object" && "result" in value) {
    return numberOf((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  }
  return null;
}

function textOf(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10); // 在 Excel 裡手打的日期
  if (typeof value === "object") {
    const v = value as unknown as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as { text: string }[]).map((t) => t.text).join("").trim();
    }
    if ("result" in v) return textOf(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text).trim();
  }
  return "";
}

/**
 * 寫一整棵子樹,先序:先寫這一列自己,再遞迴寫子項目;等子項目都寫完,
 * 才回頭補這一列的「單價(台幣)」「小計(台幣)」公式——子集的單價要指到
 * 子項目所在的列號,那些列號要等子項目寫完才知道。
 */
/** 自訂欄位的一格寫進 Excel 的樣子。 */
function customCellValue(column: BomWorkbookCustomColumn, value: unknown, userNames: Map<string, string>): string | number {
  if (value === null || value === undefined || value === false) return "";
  switch (column.type) {
    case "CHECKBOX":
      return value === true ? "是" : "";
    case "PERSON":
      return userNames.get(String(value)) ?? String(value);
    case "NUMBER":
      return typeof value === "number" ? value : String(value);
    default:
      return String(value);
  }
}

/** 這一格要嵌的圖片(附件順序,最多 MAX_EMBEDDED_PER_CELL 張)。 */
function embeddedOf(node: BomNode, columnId: string, pic: PictureContext | null) {
  if (!pic) return [];
  return (node.files?.[columnId] ?? []).filter((f) => pic.pictures.has(f.id)).slice(0, MAX_EMBEDDED_PER_CELL);
}

function writeNode(
  ws: ExcelJS.Worksheet,
  node: BomNode,
  rowRef: { current: number },
  rowNumberOf: Map<string, number>,
  custom: BomWorkbookCustomColumn[],
  userNames: Map<string, string>,
  pic: PictureContext | null
) {
  const row = rowRef.current++;
  rowNumberOf.set(node.id, row);
  const r = ws.getRow(row);
  // Excel 群組:階層 0 的列不分組,階層 1 的列是 0 的子項目…,可以在左邊的 1 / 2 / 3 按鈕或 +/- 收合。
  r.outlineLevel = Math.min(node.depth, MAX_OUTLINE_LEVEL);
  r.getCell(DEPTH_COL).value = node.depth;
  r.getCell(NAME_COL).value = node.name;
  r.getCell(VENDOR_COL).value = node.vendor;
  r.getCell(PART_COL).value = node.partNumber;
  r.getCell(QTY_COL).value = node.qty;
  r.getCell(CCY_COL).value = node.currency;
  r.getCell(NOTE_COL).value = node.note;
  r.getCell(DELIVERY_COL).value = node.deliveryDate ?? "";
  if (!node.isAssembly) {
    r.getCell(PRICE_COL).value = node.unitPrice;
    r.getCell(FX_COL).value = node.fxRate;
  }
  custom.forEach((column, i) => {
    const colNumber = FIXED_COLUMNS + 1 + i;
    if (column.type === "FILE") {
      // 檔案附件欄位:圖片嵌在格子裡(照原本的比例縮小),沒嵌的檔案(PDF、Office、webp、超過一格的張數)寫檔名。
      // 檔案本身還是要在系統上傳 / 下載;匯入時格子上的圖片會存回來(內容一樣的不重複存)。
      const embedded = embeddedOf(node, column.id, pic);
      const embeddedIds = new Set(embedded.map((f) => f.id));
      const names = (node.files?.[column.id] ?? []).filter((f) => !embeddedIds.has(f.id)).map((f) => f.fileName);
      const cell = r.getCell(colNumber);
      cell.value = names.join("、");
      if (embedded.length > 0 && pic) {
        const colPx = (ws.getColumn(colNumber).width ?? 16) * 7 + 5;
        const rowPt = PIC_BOX * 0.75 + 8 + (names.length > 0 ? 16 : 0);
        r.height = Math.max(r.height ?? 0, rowPt);
        if (names.length > 0) cell.alignment = { vertical: "bottom", wrapText: true };
        embedded.forEach((f, k) => {
          const item = pic.pictures.get(f.id)!;
          const fit = fitInBox(imageSize(item.bytes, item.ext), PIC_BOX);
          const imageId = pic.wb.addImage({
            buffer: item.bytes as unknown as ExcelJS.Buffer,
            extension: item.ext === "jpg" ? "jpeg" : (item.ext as "png" | "gif"),
          });
          ws.addImage(imageId, {
            tl: { col: colNumber - 1 + (k * (PIC_BOX + PIC_GAP) + 2) / colPx, row: row - 1 + 3 / ((r.height ?? rowPt) / 0.75) },
            ext: fit,
            editAs: "oneCell",
          });
        });
      }
      return;
    }
    r.getCell(colNumber).value = customCellValue(column, node.extra?.[column.id], userNames);
  });

  for (const child of node.children) writeNode(ws, child, rowRef, rowNumberOf, custom, userNames, pic);

  const priceLetter = ws.getColumn(9).letter; // 單價(台幣)
  const subtotalLetter = ws.getColumn(10).letter; // 小計(台幣)
  if (node.isAssembly) {
    const childRows = node.children.map((c) => rowNumberOf.get(c.id)!);
    r.getCell(9).value = { formula: childRows.map((n) => `${subtotalLetter}${n}`).join("+") || "0" };
  } else {
    r.getCell(9).value = {
      formula: `${ws.getColumn(PRICE_COL).letter}${row}*${ws.getColumn(FX_COL).letter}${row}`,
    };
  }
  r.getCell(10).value = { formula: `${priceLetter}${row}*${ws.getColumn(QTY_COL).letter}${row}` };
}

/** Excel 的群組最多 7 層;更深的列留在第 7 層。 */
const MAX_OUTLINE_LEVEL = 7;

/** 工作表上列的群組層數最深是幾。 */
function maxOutlineLevel(ws: ExcelJS.Worksheet): number {
  let max = 0;
  ws.eachRow((row) => {
    max = Math.max(max, row.outlineLevel ?? 0);
  });
  return max;
}

/**
 * 階段名稱 → Excel 工作表名稱:不能有 \ / ? * [ ] :,最長 31 個字,不分大小寫不能重複,也不能是空的。
 * 兩個階段清完之後同名(例如只差在被拿掉的符號),後來的加 (2)、(3)。
 */
function uniqueSheetName(phaseName: string, used: Set<string>): string {
  const base = phaseName.replace(/[\\/?*[\]:]/g, "_").trim().replace(/^'+|'+$/g, "").slice(0, 31) || "BOM";
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = `(${n})`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(name.toLowerCase());
  return name;
}

export async function buildBomWorkbook(input: BomWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "工作管理平台";
  wb.created = new Date();
  const custom = input.customColumns ?? [];
  const userNames = input.userNames ?? new Map<string, string>();
  const pic: PictureContext | null = input.pictures && input.pictures.size > 0 ? { wb, pictures: input.pictures } : null;
  // 檔案附件欄位的寬度:一格嵌最多張的那一格放得下(每張 PIC_BOX 像素,7 像素約一個字元寬)。
  const maxEmbedded = new Map<string, number>();
  const scan = (nodes: BomNode[]) => {
    for (const n of nodes) {
      for (const c of custom) if (c.type === "FILE") maxEmbedded.set(c.id, Math.max(maxEmbedded.get(c.id) ?? 0, embeddedOf(n, c.id, pic).length));
      scan(n.children);
    }
  };
  for (const block of input.blocks) scan(block.nodes);

  /** 一張工作表的欄寬:每個階段的工作表都一樣。 */
  function setupSheet(ws: ExcelJS.Worksheet) {
    addLogoWithReservedRows(wb, ws);
    ws.getColumn(DEPTH_COL).width = 6;
    ws.getColumn(NAME_COL).width = 24;
    ws.getColumn(VENDOR_COL).width = 16;
    ws.getColumn(PART_COL).width = 16;
    ws.getColumn(5).width = 8;
    ws.getColumn(6).width = 10;
    ws.getColumn(7).width = 7;
    ws.getColumn(8).width = 8;
    ws.getColumn(9).width = 12;
    ws.getColumn(10).width = 12;
    ws.getColumn(NOTE_COL).width = 20;
    ws.getColumn(DELIVERY_COL).width = 12;
    custom.forEach((c, i) => {
      const count = c.type === "FILE" ? (maxEmbedded.get(c.id) ?? 0) : 0;
      ws.getColumn(FIXED_COLUMNS + 1 + i).width = count > 0 ? Math.max(16, Math.ceil((count * (PIC_BOX + PIC_GAP) + 4 - 5) / 7)) : 16;
    });
    // 階層用 Excel 的「群組」分組:左邊的 1、2、3… 按鈕可以一次收合 / 展開某一層以下;摘要列(上層)在子項目的上面。
    ws.properties.outlineProperties = { summaryBelow: false, summaryRight: true };
  }

  const footnote =
    "改完存檔,回程式按「匯入 Excel」。匯入時,Excel 裡出現的每一個(產品,階段)區塊會整個" +
    "換掉,不是逐列比對——樹狀結構變了沒辦法逐列比對,所以照 Excel 裡的內容重建整棵樹。" +
    "每個階段一張工作表(名稱就是階段名稱),匯入時每一張都會讀。";

  if (input.blocks.length === 0) {
    const ws = wb.addWorksheet(SHEET_NAME);
    setupSheet(ws);
    ws.getCell(1 + LOGO_ROWS, 1).value =
      "還沒有任何 BOM。比照下面這行的格式新增一個區塊:第一列 A 欄填「BOM: 產品名稱」," +
      "B 欄填階段名稱(要是這塊看板上真的有的階段,例如 EFS、EVT);下一列是欄位標題,照抄就好;" +
      "階層從 0 開始,子項目的階層要比它的上層多 1。";
    ws.getCell(3 + LOGO_ROWS, 1).value = footnote;
    ws.getCell(3 + LOGO_ROWS, 1).font = { italic: true, color: { argb: "FF808080" } };
  }

  // 每個階段一張工作表,名稱就是階段名稱(POC、EVT1、EVT2、DVT、PVT…),照傳進來的順序(階段的時間順序);
  // 同一階段裡有幾個產品,就一個接一個的區塊。
  const sheetByPhase = new Map<string, ExcelJS.Worksheet>();
  const firstBlockDone = new Set<ExcelJS.Worksheet>();
  const usedNames = new Set<string>();
  for (const block of input.blocks) {
    let ws = sheetByPhase.get(block.phaseName);
    if (!ws) {
      ws = wb.addWorksheet(uniqueSheetName(block.phaseName, usedNames));
      setupSheet(ws);
      sheetByPhase.set(block.phaseName, ws);
    }
    // 第一個區塊從 LOGO 下面開始(LOGO 圖片可能讓 rowCount 不是 0,所以不用 rowCount 判斷是不是第一個)。
    let r = firstBlockDone.has(ws) ? ws.rowCount + 2 : 1 + LOGO_ROWS;
    firstBlockDone.add(ws); // 區塊之間留一列空白,純粹排版用,匯入時當區塊結束。
    const header = ws.getRow(r);
    header.getCell(1).value = `${BLOCK_PREFIX}${block.product}`;
    header.getCell(2).value = block.phaseName;
    header.font = { bold: true };
    r++;

    ws.getRow(r).values = [...COLUMN_HEADERS, ...custom.map((c) => c.name)];
    ws.getRow(r).font = { italic: true, color: { argb: "FF808080" } };
    r++;

    const rowRef = { current: r };
    const rowNumberOf = new Map<string, number>();
    for (const node of block.nodes) writeNode(ws, node, rowRef, rowNumberOf, custom, userNames, pic);
  }
  for (const ws of sheetByPhase.values()) {
    // 最後一行的說明。
    const note = ws.getCell(ws.rowCount + 2, 1);
    note.value = footnote;
    note.font = { italic: true, color: { argb: "FF808080" } };
    ws.properties.outlineLevelRow = Math.min(MAX_OUTLINE_LEVEL, maxOutlineLevel(ws));
  }

  // exceljs 帶著自己那份舊的 @types/node,型別上的 Buffer 跟專案的對不起來;
  // 執行期拿到的是真的 Buffer。
  // @ts-expect-error - see comment above
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

export async function parseBomWorkbook(buffer: Buffer): Promise<ParsedBomWorkbook> {
  await assertSafeXlsx(buffer); // 壓縮炸彈:先擋,不要讓 exceljs 去解壓縮
  const wb = new ExcelJS.Workbook();
  // @ts-expect-error - exceljs 的 Buffer 型別衝突
  await wb.xlsx.load(buffer);

  // 每個階段一張工作表(舊檔案是全部擠在一張「BOM」):每一張都讀,區塊表頭自己寫了產品與階段。
  if (wb.worksheets.length === 0) throw new Error("這個檔案裡沒有工作表");

  let pictureCount = 0;
  let extractedTotal = 0;
  let unsupportedTotal = 0;
  const warnings: string[] = [];
  const blocks: ParsedBomBlock[] = [];
  let current: { product: string; phaseName: string; lines: IndentedBomLine[]; extraCols: { col: number; name: string }[] } | null = null;

  function closeBlock() {
    if (!current) return;
    const { rows, warnings: treeWarnings } = reconstructBomTree(current.lines);
    warnings.push(
      ...treeWarnings.map((w) => `「${current!.product} / ${current!.phaseName}」${w}`)
    );
    blocks.push({ product: current.product, phaseName: current.phaseName, rows, extraHeaders: current.extraCols.map((c) => c.name) });
    current = null;
  }

  for (const ws of wb.worksheets) {
  // Excel 裡的圖片(浮動的、放在儲存格內的都讀):依「第幾列、第幾欄」,讀到資料列時掛到那一列。
  const extracted = await extractPictures(buffer, wb, ws);
  // 匯出時放在左上方的 LOGO 不是資料,不算進「沒對到格子的圖片」。
  const dataPictures = extracted.pictures.filter((p) => !isLogoPicture(p.bytes));
  extractedTotal += dataPictures.length;
  unsupportedTotal += extracted.unsupported;
  const picturesByCell = new Map<string, SheetPicture[]>();
  for (const p of dataPictures) {
    const key = `${p.row}:${p.col}`;
    picturesByCell.set(key, [...(picturesByCell.get(key) ?? []), p]);
  }

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const colA = textOf(row.getCell(1).value);

    if (colA.startsWith(BLOCK_PREFIX)) {
      closeBlock();
      const product = colA.slice(BLOCK_PREFIX.length).trim();
      const phaseName = textOf(row.getCell(2).value);
      if (!product || !phaseName) {
        warnings.push(`第 ${r} 列的區塊表頭缺產品或階段名稱,這個區塊略過。`);
        continue;
      }
      // 下一列是欄位標題:第 13 欄起的標題是自訂欄位。
      const titles = ws.getRow(r + 1);
      const extraCols: { col: number; name: string }[] = [];
      for (let c = FIXED_COLUMNS + 1; c <= Math.max(ws.columnCount, FIXED_COLUMNS); c++) {
        const name = textOf(titles.getCell(c).value);
        if (name) extraCols.push({ col: c, name });
      }
      current = { product, phaseName, lines: [], extraCols };
      r++; // 標題列不是資料,跳過。
      continue;
    }

    if (colA === "") {
      // 完全空白的一列結束目前的區塊——樹的階層要連續,跳過一列之後沒辦法
      // 安全地接著猜下去,不像人力表、樣機計畫那種平的清單可以直接略過。
      closeBlock();
      continue;
    }

    if (!current) continue; // 還沒進到任何區塊的雜訊列,略過。

    const depth = numberOf(row.getCell(DEPTH_COL).value);
    const name = textOf(row.getCell(NAME_COL).value);
    if (depth === null || name === "") {
      warnings.push(`「${current.product} / ${current.phaseName}」第 ${r} 列讀不出階層或名稱,這一列略過。`);
      continue;
    }

    const qty = numberOf(row.getCell(QTY_COL).value) ?? 0;
    if (!Number.isFinite(qty) || qty < 0) {
      warnings.push(`「${current.product} / ${current.phaseName}」的「${name}」數量必須是 0 或正數,這一列略過。`);
      continue;
    }
    const unitPrice = numberOf(row.getCell(PRICE_COL).value) ?? 0;
    if (unitPrice < 0) {
      warnings.push(`「${current.product} / ${current.phaseName}」的「${name}」單價不可為負,這一列略過。`);
      continue;
    }
    const currency = textOf(row.getCell(CCY_COL).value).toUpperCase() || "TWD";
    if (!/^[A-Z]{3}$/.test(currency)) {
      warnings.push(`「${current.product} / ${current.phaseName}」的「${name}」幣別看不懂,這一列略過。`);
      continue;
    }
    const fxRate = currency === "TWD" ? 1 : (numberOf(row.getCell(FX_COL).value) ?? 0);
    if (fxRate <= 0) {
      warnings.push(`「${current.product} / ${current.phaseName}」的「${name}」匯率必須大於 0,這一列略過。`);
      continue;
    }

    // 這一列的自訂欄位格子上有圖片(標題 → 圖片);是不是「檔案附件」欄位由匯入的動作決定。
    const pictures: Record<string, { bytes: Buffer; ext: string }[]> = {};
    for (const c of current.extraCols) {
      const found = picturesByCell.get(`${r}:${c.col}`);
      if (found) {
        pictures[c.name] = found.map((p) => ({ bytes: p.bytes, ext: p.ext }));
        pictureCount += found.length;
      }
    }

    current.lines.push({
      ...(Object.keys(pictures).length > 0 ? { pictures } : {}),
      depth,
      name,
      vendor: textOf(row.getCell(VENDOR_COL).value),
      partNumber: textOf(row.getCell(PART_COL).value),
      qty,
      unitPrice,
      currency,
      fxRate,
      note: textOf(row.getCell(NOTE_COL).value),
      deliveryDate: textOf(row.getCell(DELIVERY_COL).value) || null,
      ...(current.extraCols.length > 0
        ? { extra: Object.fromEntries(current.extraCols.map((c) => [c.name, textOf(row.getCell(c.col).value)])) }
        : {}),
    });
  }
  closeBlock(); // 一張工作表結束,區塊不跨工作表。
  }

  if (blocks.length === 0) {
    throw new Error(
      `找不到任何「${BLOCK_PREFIX}」開頭的區塊表頭。請用程式匯出的檔案來改,不要自己新建一份。`
    );
  }

  const totalRows = blocks.reduce((t, b) => t + b.rows.length, 0);
  if (totalRows > MAX_BOM_IMPORT_ROWS) {
    throw new Error(`這份檔案有 ${totalRows} 列 BOM,一次最多匯入 ${MAX_BOM_IMPORT_ROWS} 列(所有區塊加起來)。請分成幾個檔案匯入。`);
  }

  // 圖片不在任何 BOM 資料列的自訂欄位格子上(放在別處、那一列被略過、不支援的格式),沒有地方存。
  const orphaned = extractedTotal - pictureCount;
  if (orphaned > 0) {
    warnings.push(`Excel 裡有 ${orphaned} 張圖片不在 BOM 資料列的自訂欄位格子上(或那一列被略過),沒有匯入。照片要放在那一列「檔案附件」欄位的格子裡。`);
  }
  if (unsupportedTotal > 0) {
    warnings.push(`Excel 裡有 ${unsupportedTotal} 張圖片的格式不支援(只收 png、jpg、gif、webp)或超過數量上限,沒有匯入。`);
  }

  return { blocks, warnings, pictureCount };
}
