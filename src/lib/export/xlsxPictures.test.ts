import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { extractPictures, inCellPictures, sniffImage } from "./xlsxPictures";

const RED = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const BLUE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==", "base64");

describe("sniffImage:看檔頭認格式,不信副檔名", () => {
  it("png / jpg / gif / webp", () => {
    expect(sniffImage(RED)).toBe("png");
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("jpg");
    expect(sniffImage(Buffer.from("GIF89a....", "latin1"))).toBe("gif");
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1"))).toBe("webp");
  });
  it("其他格式與亂碼不收", () => {
    expect(sniffImage(Buffer.from("BM......", "latin1"))).toBeNull(); // bmp
    expect(sniffImage(Buffer.from("<svg></svg>"))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe("浮動在儲存格上的圖片(exceljs 讀得到的那種)", () => {
  it("回報圖片左上角落在哪一格", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("BOM");
    ws.getCell("A1").value = "x";
    const red = wb.addImage({ buffer: RED as unknown as ExcelJS.Buffer, extension: "png" });
    const blue = wb.addImage({ buffer: BLUE as unknown as ExcelJS.Buffer, extension: "png" });
    ws.addImage(red, { tl: { col: 12, row: 4 }, ext: { width: 20, height: 20 } }); // M5
    ws.addImage(blue, { tl: { col: 12, row: 5 }, ext: { width: 20, height: 20 } }); // M6
    const file = Buffer.from(await wb.xlsx.writeBuffer());

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(file as unknown as ExcelJS.Buffer);
    const out = await extractPictures(file, loaded, loaded.getWorksheet("BOM")!);
    expect(out.unsupported).toBe(0);
    expect(out.pictures.map((p) => [p.row, p.col, p.ext, p.bytes.equals(RED) ? "red" : p.bytes.equals(BLUE) ? "blue" : "?"])).toEqual([
      [5, 13, "png", "red"],
      [6, 13, "png", "blue"],
    ]);
  });
});

async function inCellWorkbook(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("xl/workbook.xml", '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="BOM" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file(
    "xl/worksheets/sheet1.xml",
    '<worksheet><sheetData><row r="5"><c r="A5" t="s"><v>0</v></c><c r="M5" t="e" vm="1"><v>#VALUE!</v></c></row><row r="6"><c r="M6" vm="2" t="e"><v>#VALUE!</v></c></row></sheetData></worksheet>'
  );
  zip.file(
    "xl/metadata.xml",
    '<metadata><metadataTypes count="1"><metadataType name="XLRICHVALUE"/></metadataTypes>' +
      '<futureMetadata name="XLRICHVALUE" count="2"><bk><extLst><ext uri="{x}"><xlrd:rvb i="0"/></ext></extLst></bk><bk><extLst><ext uri="{x}"><xlrd:rvb i="1"/></ext></extLst></bk></futureMetadata>' +
      '<valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>'
  );
  zip.file("xl/richData/rdrichvaluestructure.xml", '<rvStructures count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>');
  // 第 0 個豐富值指向關聯 1(藍),第 1 個指向關聯 0(紅):順序故意反過來,驗證不是照出現順序硬配
  zip.file("xl/richData/rdrichvalue.xml", '<rvData count="2"><rv s="0"><v>1</v><v>5</v></rv><rv s="0"><v>0</v><v>5</v></rv></rvData>');
  zip.file("xl/richData/richValueRel.xml", '<richValueRels xmlns:r="x"><rel r:id="rId1"/><rel r:id="rId2"/></richValueRels>');
  zip.file(
    "xl/richData/_rels/richValueRel.xml.rels",
    '<Relationships><Relationship Id="rId1" Type="x/image" Target="../media/image1.png"/><Relationship Id="rId2" Type="x/image" Target="../media/image2.png"/></Relationships>'
  );
  zip.file("xl/media/image1.png", RED);
  zip.file("xl/media/image2.png", BLUE);
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

describe("放在儲存格內的圖片(Microsoft 365 的「放在儲存格中」)", () => {
  it("從 vm → metadata → richData → media 找出每一格的圖片", async () => {
    const out = await inCellPictures(await inCellWorkbook(), "BOM");
    expect(out.map((p) => [p.row, p.col, p.bytes.equals(RED) ? "red" : p.bytes.equals(BLUE) ? "blue" : "?"])).toEqual([
      [5, 13, "blue"],
      [6, 13, "red"],
    ]);
  });
  it("找不到那張工作表就空", async () => {
    expect(await inCellPictures(await inCellWorkbook(), "別張")).toEqual([]);
  });
  it("沒有豐富值資料的普通 xlsx:空,不會丟錯", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("BOM").getCell("A1").value = 1;
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    expect(await inCellPictures(file, "BOM")).toEqual([]);
  });
});
