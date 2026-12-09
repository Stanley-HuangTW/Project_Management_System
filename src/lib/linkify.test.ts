import { describe, expect, it } from "vitest";
import { splitUrls } from "./linkify";

const urls = (text: string) => splitUrls(text).filter((s) => s.kind === "url").map((s) => s.text);

describe("splitUrls", () => {
  it("沒有網址就是原文一段", () => {
    expect(splitUrls("只是文字")).toEqual([{ kind: "text", text: "只是文字" }]);
    expect(splitUrls("")).toEqual([]);
  });

  it("回報裡的三行:中文標籤加全形冒號後面接網址、網址內有 ? & =", () => {
    const text = [
      "power tree:https://drive.google.com/open?id=1zJUwmvq5kr5V8L7T_dCc0BX8lV0VuWLX&usp=drive_fs",
      "vcu 線材規劃:https://docs.google.com/spreadsheets/d/1Ulnsiooffgoq8-QW_q8TITaxKVcB-VgB2bRE685T4rk?usp=drive_fs",
    ].join("\n");
    expect(urls(text)).toEqual([
      "https://drive.google.com/open?id=1zJUwmvq5kr5V8L7T_dCc0BX8lV0VuWLX&usp=drive_fs",
      "https://docs.google.com/spreadsheets/d/1Ulnsiooffgoq8-QW_q8TITaxKVcB-VgB2bRE685T4rk?usp=drive_fs",
    ]);
  });

  it("遇到全形標點或中文就停,不把後面的字吃進去", () => {
    expect(urls("見(https://example.com/a)就好")).toEqual(["https://example.com/a"]);
    expect(urls("https://example.com/a,另外 https://example.com/b。")).toEqual(["https://example.com/a", "https://example.com/b"]);
    expect(urls("https://example.com/a請看")).toEqual(["https://example.com/a"]);
  });

  it("結尾的半形標點與沒成對的括號不算網址", () => {
    expect(urls("看 https://example.com/a.")).toEqual(["https://example.com/a"]);
    expect(urls("(see https://example.com/a)")).toEqual(["https://example.com/a"]);
    expect(urls("https://example.com/wiki/Foo_(bar)")).toEqual(["https://example.com/wiki/Foo_(bar)"]);
    expect(urls("https://example.com/a?x=1&y=2;")).toEqual(["https://example.com/a?x=1&y=2"]);
  });

  it("文字與網址依原順序交錯,拼回去等於原文", () => {
    const text = "前 https://a.com/x 中 https://b.com/y 後";
    const segments = splitUrls(text);
    expect(segments.map((s) => s.kind)).toEqual(["text", "url", "text", "url", "text"]);
    expect(segments.map((s) => s.text).join("")).toBe(text);
  });

  it("只認 http / https;沒有主機名稱的不算", () => {
    expect(urls("javascript:alert(1) data:text/html,x ftp://a.com")).toEqual([]);
    expect(urls("http:// 和 https://")).toEqual([]);
    expect(urls("HTTP://EXAMPLE.COM/A")).toEqual(["HTTP://EXAMPLE.COM/A"]);
  });
});
