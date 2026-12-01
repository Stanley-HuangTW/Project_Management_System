import { inflateRaw } from "zlib";
import { promisify } from "util";
import type ExcelJS from "exceljs";

/**
 * 讀 Excel 工作表裡的圖片,告訴你每一張在哪一格(列、欄)。兩種放法都認:
 *
 *  1. 浮動在儲存格上的圖片(插入 → 圖片 → 放在儲存格上方,Excel 一直以來的樣子):exceljs 讀得到,
 *     位置是圖片左上角落在哪一格。
 *  2. 「放在儲存格內」的圖片(Microsoft 365 的「放在儲存格中」,貼上圖片預設就是這種):圖片是儲存格的「值」,
 *     exceljs 完全不讀。這種要自己從壓縮檔裡讀:儲存格上有 vm 屬性 → metadata.xml → richData 的結構 → 關聯檔 → media。
 *
 * 純函式(輸入是檔案的位元組與已經讀進來的 exceljs 工作簿),不碰磁碟與資料庫。只收 png / jpg / gif / webp
 * (看檔頭的位元組認,不信副檔名),其他格式(emf、wmf、bmp…)略過並回報數量。
 */

export type PictureExt = "png" | "jpg" | "gif" | "webp";
export type SheetPicture = { row: number; col: number; bytes: Buffer; ext: PictureExt };
export type ExtractedPictures = { pictures: SheetPicture[]; unsupported: number };

/** 一次最多讀幾張圖(超過的略過):一份 BOM 不會有幾千張照片,再多是亂放或惡意檔案。 */
export const MAX_SHEET_PICTURES = 2000;
const MAX_PICTURE_BYTES = 50 * 1024 * 1024;

const inflate = promisify(inflateRaw);

/** 看檔頭認圖片格式;不是支援的格式回 null。 */
export function sniffImage(b: Buffer): PictureExt | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 6 && b.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// ---------- 讀 zip(只讀需要的幾個項目;檔案已經先過 xlsxGuard,大小與項目數都擋過了)----------

type ZipEntry = { method: number; compressed: number; localOffset: number };

function openZip(buf: Buffer): Map<string, ZipEntry> {
  const entries = new Map<string, ZipEntry>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return entries;
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compressed = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    entries.set(buf.toString("utf8", pos + 46, pos + 46 + nameLen), { method, compressed, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readEntry(buf: Buffer, entry: ZipEntry | undefined): Promise<Buffer | null> {
  if (!entry || buf.readUInt32LE(entry.localOffset) !== 0x04034b50) return null;
  const nameLen = buf.readUInt16LE(entry.localOffset + 26);
  const extraLen = buf.readUInt16LE(entry.localOffset + 28);
  const start = entry.localOffset + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + entry.compressed);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method !== 8) return null;
  try {
    return (await inflate(raw, { maxOutputLength: MAX_PICTURE_BYTES })) as Buffer;
  } catch {
    return null;
  }
}

// ---------- 很小的 XML 工具(這幾個檔案的結構很固定,用不著完整的 XML 解析器)----------

const attr = (tag: string, name: string): string | null => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function colNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** 相對於某個項目所在資料夾的路徑,換成壓縮檔裡的完整路徑("xl/richData" + "../media/a.png" → "xl/media/a.png")。 */
function resolveTarget(baseDir: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = baseDir.split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== "." && seg !== "") parts.push(seg);
  }
  return parts.join("/");
}

/** 「放在儲存格內」的圖片:儲存格(列、欄)→ 圖片位元組。 */
export async function inCellPictures(buf: Buffer, sheetName: string): Promise<{ row: number; col: number; bytes: Buffer }[]> {
  const zip = openZip(buf);
  const text = async (name: string) => (await readEntry(buf, zip.get(name)))?.toString("utf8") ?? null;

  // 1. 工作表的檔案路徑
  const workbookXml = await text("xl/workbook.xml");
  const workbookRels = await text("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !workbookRels) return [];
  const sheetTag = [...workbookXml.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => unescapeXml(attr(t, "name") ?? "") === sheetName);
  const rid = sheetTag ? (/\br:id="([^"]*)"/.exec(sheetTag)?.[1] ?? null) : null;
  const relTag = rid ? [...workbookRels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, "Id") === rid) : null;
  const sheetTarget = relTag ? attr(relTag, "Target") : null;
  if (!sheetTarget) return [];
  const sheetXml = await text(resolveTarget("xl", sheetTarget));
  if (!sheetXml) return [];

  // 2. 有 vm 屬性的儲存格(值是「豐富值」,圖片就是其中一種)
  const cells: { row: number; col: number; vm: number }[] = [];
  for (const m of sheetXml.matchAll(/<c\b([^>]*)>/g)) {
    const vm = attr(m[1], "vm");
    const ref = /^([A-Z]+)(\d+)$/.exec(attr(m[1], "r") ?? "");
    if (vm && ref) cells.push({ row: Number(ref[2]), col: colNumber(ref[1]), vm: Number(vm) });
  }
  if (cells.length === 0) return [];

  // 3. vm → 第幾個豐富值(metadata.xml)
  const meta = await text("xl/metadata.xml");
  if (!meta) return [];
  const future = /<futureMetadata\b[^>]*name="XLRICHVALUE"[^>]*>([\s\S]*?)<\/futureMetadata>/.exec(meta)?.[1] ?? "";
  const rvIndexOfFuture = [...future.matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map((m) => {
    const i = /<xlrd:rvb\s+i="(\d+)"/.exec(m[1])?.[1];
    return i === undefined ? -1 : Number(i);
  });
  const valueMeta = /<valueMetadata\b[^>]*>([\s\S]*?)<\/valueMetadata>/.exec(meta)?.[1] ?? "";
  const futureOfVm = [...valueMeta.matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map((m) => {
    const v = /<rc\b[^>]*\bv="(\d+)"/.exec(m[1])?.[1];
    return v === undefined ? -1 : Number(v);
  });

  // 4. 豐富值 → 圖片的關聯編號(結構檔說明每個欄位是什麼;圖片那個欄叫 _rvRel:LocalImageIdentifier)
  const structuresXml = (await text("xl/richData/rdrichvaluestructure.xml")) ?? "";
  const imageKeyIndex = [...structuresXml.matchAll(/<s\b[^>]*>([\s\S]*?)<\/s>/g)].map((m) =>
    [...m[1].matchAll(/<k\b[^>]*>/g)].findIndex((k) => attr(k[0], "n") === "_rvRel:LocalImageIdentifier")
  );
  const richValuesXml = (await text("xl/richData/rdrichvalue.xml")) ?? "";
  const richValues = [...richValuesXml.matchAll(/<rv\b([^>]*)>([\s\S]*?)<\/rv>/g)].map((m) => ({
    structure: Number(attr(m[1], "s") ?? -1),
    values: [...m[2].matchAll(/<v>([^<]*)<\/v>/g)].map((v) => v[1]),
  }));

  // 5. 關聯編號 → media 檔案
  const relListXml = (await text("xl/richData/richValueRel.xml")) ?? "";
  const relIds = [...relListXml.matchAll(/<rel\b[^>]*>/g)].map((m) => /\br:id="([^"]*)"/.exec(m[0])?.[1] ?? "");
  const relsXml = (await text("xl/richData/_rels/richValueRel.xml.rels")) ?? "";
  const targetOfRid = new Map(
    [...relsXml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id") ?? "", attr(m[0], "Target") ?? ""] as const)
  );

  const out: { row: number; col: number; bytes: Buffer }[] = [];
  for (const cell of cells) {
    const futureIdx = futureOfVm[cell.vm - 1];
    const rvIdx = futureIdx === undefined || futureIdx < 0 ? -1 : (rvIndexOfFuture[futureIdx] ?? -1);
    const rv = rvIdx >= 0 ? richValues[rvIdx] : undefined;
    if (!rv) continue;
    const keyIdx = imageKeyIndex[rv.structure] ?? -1;
    if (keyIdx < 0) continue; // 不是圖片的豐富值(資料類型之類)
    const relIdx = Number(rv.values[keyIdx]);
    const target = targetOfRid.get(relIds[relIdx] ?? "");
    if (!target) continue;
    const bytes = await readEntry(buf, zip.get(resolveTarget("xl/richData", target)));
    if (bytes) out.push({ row: cell.row, col: cell.col, bytes });
  }
  return out;
}

/** 浮動在儲存格上的圖片:圖片左上角落在哪一格,就算那一格的。 */
function floatingPictures(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): { row: number; col: number; bytes: Buffer }[] {
  const out: { row: number; col: number; bytes: Buffer }[] = [];
  for (const image of ws.getImages()) {
    const media = wb.getImage(Number(image.imageId));
    const tl = image.range.tl as { nativeRow?: number; nativeCol?: number; row: number; col: number };
    if (!media?.buffer) continue;
    out.push({
      row: (tl.nativeRow ?? Math.floor(tl.row)) + 1,
      col: (tl.nativeCol ?? Math.floor(tl.col)) + 1,
      bytes: Buffer.from(media.buffer as ArrayBuffer),
    });
  }
  return out;
}

/** 這張工作表上所有認得的圖片(兩種放法合起來),一張一筆,附上在哪一格。 */
export async function extractPictures(buffer: Buffer, wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): Promise<ExtractedPictures> {
  let raw: { row: number; col: number; bytes: Buffer }[] = floatingPictures(wb, ws);
  try {
    raw = [...raw, ...(await inCellPictures(buffer, ws.name))];
  } catch {
    // 儲存格內圖片的結構讀不懂(不同版本的 Excel 寫法不一樣):浮動的圖片照樣收,這一類略過。
  }
  const pictures: SheetPicture[] = [];
  let unsupported = 0;
  for (const p of raw) {
    if (pictures.length >= MAX_SHEET_PICTURES) {
      unsupported++;
      continue;
    }
    const ext = p.bytes.length > 0 && p.bytes.length <= MAX_PICTURE_BYTES ? sniffImage(p.bytes) : null;
    if (!ext) {
      unsupported++;
      continue;
    }
    pictures.push({ row: p.row, col: p.col, bytes: p.bytes, ext });
  }
  return { pictures, unsupported };
}
