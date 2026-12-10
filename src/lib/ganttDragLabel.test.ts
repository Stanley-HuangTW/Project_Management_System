import { describe, expect, it } from "vitest";
import { dragLabel } from "./ganttDragLabel";

// 2026-12-01(週二)起的 30 天
const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)));
const DAY = 20;
const base = {
  dayWidth: DAY,
  days,
  originStartIndex: 2, // 12/3(週四)
  originEndIndex: 6, // 12/7(週一)
  rangeStart: days[2],
  rangeEnd: days[6],
  holidaySet: new Set<string>(),
};

describe("dragLabel", () => {
  it("拖結束端往右 3 天:延長 3 天,標出新的結束日", () => {
    const l = dragLabel({ ...base, edge: "end", offsetPx: 3 * DAY, durationMode: "CALENDAR", durationDays: 5 });
    expect(l).toMatchObject({ text: "延長 3 天 · 結束 12/10", summary: "延長 3 天", side: "right" });
  });

  it("附上調整前 → 調整後的比較:開始日、結束日(年-月-日(週幾))、天數", () => {
    const l = dragLabel({ ...base, edge: "end", offsetPx: 3 * DAY, durationMode: "CALENDAR", durationDays: 5 });
    expect(l?.rows).toEqual([
      { label: "開始", before: "2026-12-03(週四)", after: "2026-12-03(週四)", changed: false },
      { label: "結束", before: "2026-12-07(週一)", after: "2026-12-10(週四)", changed: true },
      { label: "天數", before: "5", after: "8(+3)", changed: true },
    ]);
  });

  it("工作天模式的天數列寫「工作天數」;縮短寫負數", () => {
    const l = dragLabel({ ...base, edge: "end", offsetPx: -2 * DAY, durationMode: "BUSINESS", durationDays: 3 });
    expect(l?.rows.map((r) => r.label)).toEqual(["開始", "結束", "工作天數"]);
    expect(l?.rows[2].changed).toBe(true);
    expect(l?.rows[2].after).toMatch(/\(-\d+\)$/);
  });

  it("整條搬移:開始、結束都往後,天數不變(沒有 +/-)", () => {
    const l = dragLabel({ ...base, edge: "move", offsetPx: 4 * DAY, durationMode: "CALENDAR", durationDays: 5 });
    expect(l?.rows).toEqual([
      { label: "開始", before: "2026-12-03(週四)", after: "2026-12-07(週一)", changed: true },
      { label: "結束", before: "2026-12-07(週一)", after: "2026-12-11(週五)", changed: true },
      { label: "天數", before: "5", after: "5", changed: false },
    ]);
  });

  it("拖結束端往左:縮短;最少留 1 天(不會縮到開始日前面)", () => {
    expect(dragLabel({ ...base, edge: "end", offsetPx: -2 * DAY, durationMode: "CALENDAR", durationDays: 5 })?.text).toBe("縮短 2 天 · 結束 12/05");
    expect(dragLabel({ ...base, edge: "end", offsetPx: -99 * DAY, durationMode: "CALENDAR", durationDays: 5 })?.text).toBe("縮短 4 天 · 結束 12/03");
  });

  it("拖開始端:往左延長、往右縮短,標籤放在長條左邊", () => {
    const left = dragLabel({ ...base, edge: "start", offsetPx: -2 * DAY, durationMode: "CALENDAR", durationDays: 5 });
    expect(left).toMatchObject({ text: "延長 2 天 · 開始 12/01", side: "left" });
    expect(dragLabel({ ...base, edge: "start", offsetPx: DAY, durationMode: "CALENDAR", durationDays: 5 })?.text).toBe("縮短 1 天 · 開始 12/04");
  });

  it("工作天模式:算的是工作天數的變化,拖到週末(多了兩個日曆天)工作天數不變", () => {
    // 12/7(週一)結束,往右 5 天到 12/12(週六):中間 12/8~12/11 是 4 個工作天
    const l = dragLabel({ ...base, edge: "end", offsetPx: 5 * DAY, durationMode: "BUSINESS", durationDays: 3 });
    expect(l?.text).toBe("延長 4 天 · 結束 12/12");
    // 週六往右拖到週日:工作天沒有增加
    const weekend = dragLabel({ ...base, originEndIndex: 11, rangeEnd: days[11], edge: "end", offsetPx: DAY, durationMode: "BUSINESS", durationDays: 7 });
    expect(weekend?.text).toBe("工作天數不變 · 結束 12/13");
  });

  it("整條搬移:延後 / 提前幾天,天數不變", () => {
    expect(dragLabel({ ...base, edge: "move", offsetPx: 4 * DAY, durationMode: "CALENDAR", durationDays: 5 })).toMatchObject({ text: "延後 4 天 · 開始 12/07", side: "right" });
    expect(dragLabel({ ...base, edge: "move", offsetPx: -2 * DAY, durationMode: "CALENDAR", durationDays: 5 })?.text).toBe("提前 2 天 · 開始 12/01");
  });

  it("搬移不會超出時間軸:最前面只能到第 0 天", () => {
    expect(dragLabel({ ...base, edge: "move", offsetPx: -50 * DAY, durationMode: "CALENDAR", durationDays: 5 })?.text).toBe("提前 2 天 · 開始 12/01");
  });

  it("只是點一下、或還沒移到下一天:沒有標籤", () => {
    expect(dragLabel({ ...base, edge: "move", offsetPx: 2, durationMode: "CALENDAR", durationDays: 5 })).toBeNull();
    expect(dragLabel({ ...base, edge: "end", offsetPx: 4, durationMode: "CALENDAR", durationDays: 5 })).toBeNull();
    expect(dragLabel({ ...base, edge: "end", offsetPx: 8, durationMode: "CALENDAR", durationDays: 5 })).toBeNull(); // 8px < 半天(10px),放開還是原位
  });
});
