import qrcode from "qrcode-generator";

/**
 * 把一段文字(網址)做成 QR Code 的 SVG 路徑:一格一單位,四周留 margin 格白邊(掃描需要)。
 * 畫面自己畫 <svg>,不必塞 HTML 字串。容錯等級 M(約 15% 被遮住還讀得到)。
 */
export function qrPath(text: string, margin = 4): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
    }
  }
  return { size: n + margin * 2, path };
}
