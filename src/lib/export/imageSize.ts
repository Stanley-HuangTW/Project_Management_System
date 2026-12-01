/**
 * 讀圖片檔頭,得到寬與高(像素)。匯出 Excel 時要照圖片原本的比例縮放,不然照片會被壓扁或拉長。
 * 只認 png / jpg / gif / webp(跟匯入、預覽一樣的範圍);讀不出來回 null,呼叫端當正方形。純函式。
 */
export function imageSize(b: Buffer, ext: "png" | "jpg" | "gif" | "webp"): { width: number; height: number } | null {
  try {
    if (ext === "png") {
      if (b.length < 24) return null;
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
    if (ext === "gif") {
      if (b.length < 10) return null;
      return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    }
    if (ext === "jpg") {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        // SOF0–SOF15(不含 DHT 0xC4、JPG 0xC8、DAC 0xCC):這個區段裡有尺寸。
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
        }
        i += 2 + b.readUInt16BE(i + 2);
      }
      return null;
    }
    // webp:RIFF....WEBP 後面是第一個區塊,有三種寫法
    const chunk = b.toString("latin1", 12, 16);
    if (chunk === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      return {
        width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
        height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
      };
    }
    if (chunk === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    return null;
  } catch {
    return null;
  }
}

/** 放進 box × box 的方框裡,照比例縮小(不放大小圖);讀不出尺寸就用方框。 */
export function fitInBox(size: { width: number; height: number } | null, box: number): { width: number; height: number } {
  if (!size || size.width <= 0 || size.height <= 0) return { width: box, height: box };
  const scale = Math.min(1, box / size.width, box / size.height);
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}
