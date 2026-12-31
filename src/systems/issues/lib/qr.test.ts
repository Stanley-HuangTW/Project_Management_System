import { describe, expect, it } from "vitest";
import qrcode from "qrcode-generator";
import { qrPath } from "./qr";

describe("qrPath", () => {
  const url = "https://pm.example.com/issues/new/quick";

  it("畫出來的黑格跟 QR 本身一格一格相同(欄是 x、列是 y,沒有轉置),四周有白邊", () => {
    const margin = 4;
    const { size, path } = qrPath(url, margin);
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    expect(size).toBe(n + margin * 2);
    const drawn = new Set([...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => `${m[1]},${m[2]}`));
    const expected = new Set<string>();
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (qr.isDark(row, col)) expected.add(`${col + margin},${row + margin}`);
    expect(drawn).toEqual(expected);
  });

  it("網址不同,圖也不同", () => {
    expect(qrPath(url).path).not.toBe(qrPath(`${url}?x=1`).path);
  });
});
