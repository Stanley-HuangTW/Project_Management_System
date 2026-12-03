import { describe, expect, it } from "vitest";
import { compareSchedules, compareWbs, currentSnapshots, describeDelta, describeOverlayShift, type ScheduleSnap } from "./scheduleCompare";

const items = [
  { id: "a", name: "規格", wbs: "1.1", group: "G" },
  { id: "b", name: "設計", wbs: "1.2", group: "G" },
  { id: "c", name: "打樣", wbs: "1.3", group: "G" },
  { id: "d", name: "測試", wbs: "1.4", group: "G" },
  { id: "e", name: "量產", wbs: "1.5", group: "G" },
  { id: "f", name: "從沒排過", wbs: "1.6", group: "G" },
];
const snap = (start: string, end: string): ScheduleSnap => ({ start, end });

describe("compareSchedules", () => {
  const a = new Map<string, ScheduleSnap>([
    ["a", snap("2026-01-05", "2026-01-09")],
    ["b", snap("2026-01-12", "2026-01-16")],
    ["c", snap("2026-01-19", "2026-01-23")],
    ["d", snap("2026-01-26", "2026-01-30")],
    ["e", { start: null, end: null }],
  ]);
  const b = new Map<string, ScheduleSnap>([
    ["a", snap("2026-01-05", "2026-01-09")], // 沒變
    ["b", snap("2026-01-14", "2026-01-20")], // 延後
    ["c", snap("2026-01-19", "2026-01-21")], // 提前、工期縮短
    ["d", snap("2026-01-27", "2026-01-30")], // 完成日沒變、開始日晚
    ["e", snap("2026-02-02", "2026-02-06")], // 新排入
  ]);
  const { rows, summary } = compareSchedules(items, a, b);
  const of = (id: string) => rows.find((r) => r.item.id === id)!;

  it("沒變的不列、兩邊都沒日期的不算", () => {
    expect(rows.map((r) => r.item.id)).toEqual(["b", "c", "d", "e"]);
    expect(summary).toMatchObject({ total: 5, changed: 4, unchanged: 1 });
  });
  it("延後 / 提前:看完成日;工期變了幾天", () => {
    expect(of("b")).toMatchObject({ kind: "later", startDelta: 2, endDelta: 4, spanDelta: 2 });
    expect(of("c")).toMatchObject({ kind: "earlier", startDelta: 0, endDelta: -2, spanDelta: -2 });
  });
  it("完成日沒變但開始日變了 = changed", () => {
    expect(of("d")).toMatchObject({ kind: "changed", startDelta: 1, endDelta: 0, spanDelta: -1 });
  });
  it("原本沒有日期現在有 = added;現在沒有 = removed", () => {
    expect(of("e")).toMatchObject({ kind: "added", a: null, startDelta: null, spanDelta: null });
    const back = compareSchedules(items, b, new Map([["a", snap("2026-01-05", "2026-01-09")]]));
    expect(back.rows.find((r) => r.item.id === "e")).toMatchObject({ kind: "removed", b: null });
    expect(back.summary.byKind.removed).toBe(4);
  });
  it("各類筆數", () => {
    expect(summary.byKind).toEqual({ later: 1, earlier: 1, changed: 1, added: 1, removed: 0 });
  });
  it("跨月 / 跨年的日曆天差", () => {
    const r = compareSchedules([items[0]], new Map([["a", snap("2026-12-28", "2026-12-31")]]), new Map([["a", snap("2027-01-04", "2027-01-07")]]));
    expect(r.rows[0]).toMatchObject({ startDelta: 7, endDelta: 7, kind: "later", spanDelta: 0 });
  });
});

describe("輔助", () => {
  it("describeDelta", () => {
    expect(describeDelta(3)).toBe("延後 3 天");
    expect(describeDelta(-2)).toBe("提前 2 天");
    expect(describeDelta(0)).toBe("沒變");
    expect(describeDelta(null)).toBe("—");
  });
  it("currentSnapshots:自己的開始日 + 天數(日曆天 5 天 = 起算 5 天);沒有天數的不列", () => {
    const cell = (columnId: string, value: unknown) => ({ columnId, value }) as never;
    const m = currentSnapshots(
      [
        { id: "x", cellValues: [cell("s", "2026-03-02"), cell("d", 5)] },
        { id: "y", cellValues: [cell("s", "2026-03-02")] },
      ],
      "s",
      "d",
      "CALENDAR",
      new Set()
    );
    expect(m.get("x")).toEqual({ start: "2026-03-02", end: "2026-03-06" });
    expect(m.has("y")).toBe(false);
  });
  it("compareWbs:1.10 在 1.9 後面", () => {
    expect(["1.10", "1.9", "1.2"].sort(compareWbs)).toEqual(["1.2", "1.9", "1.10"]);
  });
});

describe("describeOverlayShift", () => {
  it("寫出舊的起訖,以及目前的開始 / 結束各延後或提前幾天", () => {
    const text = describeOverlayShift("舊", { start: "2026-12-01", end: "2026-12-10" }, { start: "2026-12-04", end: "2026-12-08" });
    expect(text).toContain("開始 延後 3 天");
    expect(text).toContain("結束 提前 2 天");
  });
  it("沒變的寫「不變」;目前沒有日期就說沒有", () => {
    expect(describeOverlayShift("舊", { start: "2026-12-01", end: "2026-12-10" }, { start: "2026-12-01", end: "2026-12-12" })).toContain("開始 不變、結束 延後 2 天");
    expect(describeOverlayShift("舊", { start: "2026-12-01", end: "2026-12-10" }, undefined)).toContain("目前沒有日期");
  });
});
