import { describe, expect, it } from "vitest";
import { bomDepthCount, defaultShareLevel, pieSlicePath, shareSlices } from "./bomShare";

const lines = [
  { id: "a", name: "主板", depth: 0, isAssembly: true },
  { id: "a1", name: "晶片", depth: 1, isAssembly: false },
  { id: "a2", name: "電容", depth: 1, isAssembly: false },
  { id: "b", name: "外殼", depth: 0, isAssembly: false },
  { id: "c", name: "線材", depth: 0, isAssembly: false },
];
const shares = new Map([
  ["a", 70],
  ["a1", 50],
  ["a2", 20],
  ["b", 25],
  ["c", 5],
]);

describe("shareSlices", () => {
  it("最上層:由大到小,金額照占比換回台幣", () => {
    const s = shareSlices(lines, shares, 200, 1);
    expect(s.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(s.reduce((n, x) => n + x.pct, 0)).toBe(100);
    expect(s[0].twd).toBe(140);
  });
  it("最底層零件:組件本身不算,只列沒有子項目的列", () => {
    const s = shareSlices(lines, shares, 200, "leaf");
    expect(s.map((x) => x.id)).toEqual(["a1", "b", "a2", "c"]);
    expect(s.reduce((n, x) => n + x.pct, 0)).toBe(100);
  });
  it("占比是 0 的不畫", () => {
    const s = shareSlices(lines, new Map([["a", 0], ["b", 100]]), 10, 1);
    expect(s.map((x) => x.id)).toEqual(["b"]);
  });
  it("超過上限:小的合併成「其他」,總和不變", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, name: `零件${i}`, depth: 0, isAssembly: false }));
    const map = new Map(many.map((l, i) => [l.id, 15 - i] as const));
    const total = [...map.values()].reduce((a, b) => a + b, 0);
    const s = shareSlices(many, new Map([...map].map(([k, v]) => [k, (v / total) * 100] as const)), 1000, 1, 5);
    expect(s).toHaveLength(5);
    expect(s[4].other).toBe(true);
    expect(s[4].label).toBe("其他(11 項)");
    expect(s.reduce((n, x) => n + x.pct, 0)).toBeCloseTo(100, 6);
    expect(s.slice(0, 4).map((x) => x.id)).toEqual(["p0", "p1", "p2", "p3"]);
  });
  it("沒有名字的列有預設標籤、沒有資料就是空", () => {
    expect(shareSlices([{ id: "x", name: " ", depth: 0, isAssembly: false }], new Map([["x", 100]]), 1, 1)[0].label).toBe("(未命名)");
    expect(shareSlices([], new Map(), 0, 1)).toEqual([]);
  });
});

describe("看第幾層", () => {
  // 整份 BOM 掛在一個總成底下:總成(100%)→ 主板(70%,底下晶片 50 / 電容 20)、外殼 25、線材 5
  const rooted = [
    { id: "r", name: "整機", depth: 0, isAssembly: true },
    { id: "a", name: "主板", depth: 1, isAssembly: true },
    { id: "a1", name: "晶片", depth: 2, isAssembly: false },
    { id: "a2", name: "電容", depth: 2, isAssembly: false },
    { id: "b", name: "外殼", depth: 1, isAssembly: false },
    { id: "c", name: "線材", depth: 1, isAssembly: false },
  ];
  const rootedShares = new Map([["r", 100], ["a", 70], ["a1", 50], ["a2", 20], ["b", 25], ["c", 5]]);
  it("深度", () => {
    expect(bomDepthCount(rooted)).toBe(3);
    expect(bomDepthCount([])).toBe(1);
  });
  it("第 2 層:主板、外殼、線材;第 3 層:主板底下展開,外殼、線材(比較淺又沒有子項目)照算", () => {
    expect(shareSlices(rooted, rootedShares, 100, 2).map((s) => s.id)).toEqual(["a", "b", "c"]);
    const l3 = shareSlices(rooted, rootedShares, 100, 3);
    expect(l3.map((s) => s.id)).toEqual(["a1", "b", "a2", "c"]);
    expect(l3.reduce((n, s) => n + s.pct, 0)).toBe(100);
  });
  it("預設層:最上層只有一塊就往下找第一個有兩塊以上的", () => {
    expect(defaultShareLevel(rooted, rootedShares)).toBe(2);
    expect(defaultShareLevel(lines, shares)).toBe(1);
    expect(defaultShareLevel([{ id: "x", name: "x", depth: 0, isAssembly: false }], new Map([["x", 100]]))).toBe(1);
  });
});

describe("pieSlicePath", () => {
  it("四分之一圓:從正上方畫到右邊", () => {
    expect(pieSlicePath(50, 50, 40, 0, Math.PI / 2)).toBe("M 50 50 L 50.00 10.00 A 40 40 0 0 1 90.00 50.00 Z");
  });
  it("超過半圓用大弧", () => {
    expect(pieSlicePath(50, 50, 40, 0, Math.PI * 1.5)).toContain("A 40 40 0 1 1");
  });
  it("整圓拆成兩段半圓", () => {
    const d = pieSlicePath(50, 50, 40, 0, Math.PI * 2);
    expect(d.match(/A /g)).toHaveLength(2);
  });
});
