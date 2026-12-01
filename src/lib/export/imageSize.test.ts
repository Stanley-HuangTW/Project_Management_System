import { describe, expect, it } from "vitest";
import { fitInBox, imageSize } from "./imageSize";

function png(w: number, h: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}

describe("imageSize", () => {
  it("png / gif", () => {
    expect(imageSize(png(640, 480), "png")).toEqual({ width: 640, height: 480 });
    const gif = Buffer.alloc(13);
    gif.write("GIF89a", 0, "latin1");
    gif.writeUInt16LE(320, 6);
    gif.writeUInt16LE(200, 8);
    expect(imageSize(gif, "gif")).toEqual({ width: 320, height: 200 });
  });
  it("jpg:跳過前面的區段,找到 SOF0", () => {
    // SOI + APP0(長度 16)+ SOF0(高 300、寬 400)
    const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
    const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0x90, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]);
    expect(imageSize(jpg, "jpg")).toEqual({ width: 400, height: 300 });
  });
  it("讀不出來回 null,不丟錯", () => {
    expect(imageSize(Buffer.alloc(4), "png")).toBeNull();
    expect(imageSize(Buffer.from([0xff, 0xd8, 0x00]), "jpg")).toBeNull();
  });
});

describe("fitInBox", () => {
  it("大圖照比例縮進方框;小圖不放大;讀不出尺寸用方框", () => {
    expect(fitInBox({ width: 800, height: 400 }, 56)).toEqual({ width: 56, height: 28 });
    expect(fitInBox({ width: 400, height: 800 }, 56)).toEqual({ width: 28, height: 56 });
    expect(fitInBox({ width: 20, height: 10 }, 56)).toEqual({ width: 20, height: 10 });
    expect(fitInBox(null, 56)).toEqual({ width: 56, height: 56 });
  });
});
