import { describe, expect, it } from "vitest";
import { completingItem, spreadBackwards, spreadMany } from "./completionTime";

const base = { hoursPerDay: 8, logged: {}, holidays: new Set<string>() };

describe("spreadBackwards", () => {
  it("從完成日往前,每天最多 8 小時,跳過週末", () => {
    // 2026-12-28 是週一
    const { rows, unallocated } = spreadBackwards({ ...base, endDate: "2026-12-28", hours: 20 });
    expect(rows).toEqual([
      { date: "2026-12-24", hours: 4, already: 0 },
      { date: "2026-12-25", hours: 8, already: 0 },
      { date: "2026-12-28", hours: 8, already: 0 },
    ]);
    expect(unallocated).toBe(0);
  });

  it("扣掉那天已經登記的時數,滿的日子跳過", () => {
    const { rows } = spreadBackwards({
      ...base,
      endDate: "2026-12-31",
      hours: 10,
      logged: { "2026-12-31": 6, "2026-12-30": 8, "2026-12-29": 1.5 },
    });
    expect(rows).toEqual([
      { date: "2026-12-28", hours: 1.5, already: 0 },
      { date: "2026-12-29", hours: 6.5, already: 1.5 },
      { date: "2026-12-31", hours: 2, already: 6 },
    ]);
  });

  it("完成日是假日也算,更早的公司假日跳過", () => {
    // 2027-01-02 是週六,01-01 是假日
    const { rows } = spreadBackwards({ ...base, endDate: "2027-01-02", hours: 9, holidays: new Set(["2027-01-01"]) });
    expect(rows.map((r) => [r.date, r.hours])).toEqual([
      ["2026-12-31", 1],
      ["2027-01-02", 8],
    ]);
  });
});

describe("spreadMany", () => {
  it("後面的工作項接著往前排,不會重複用同一段時間", () => {
    const [a, b] = spreadMany({ ...base, endDate: "2026-12-31", hours: [10, 8] });
    expect(a.rows.map((r) => [r.date, r.hours])).toEqual([
      ["2026-12-30", 2],
      ["2026-12-31", 8],
    ]);
    expect(b.rows.map((r) => [r.date, r.hours, r.already])).toEqual([
      ["2026-12-29", 2, 0],
      ["2026-12-30", 6, 2],
    ]);
  });
});

describe("completingItem", () => {
  const board = (status: string | null, progress: number | null) => ({
    columns: [
      { id: "s", type: "STATUS", name: "Status", options: { statuses: [{ id: "wip", label: "In Progress", color: "#000" }, { id: "done", label: "Completed", color: "#000" }] } },
      { id: "p", type: "NUMBER", name: "% Done", options: null },
    ],
    progressColumnId: "p",
    reportStatusColumnId: null,
    reportDoneOptionIds: [],
    items: [{ id: "i", name: "打樣", cellValues: [{ columnId: "s", value: status }, { columnId: "p", value: progress }] }],
  });
  const edit = (columnId: string, after: unknown) => ({ itemId: "i", columnId, before: null, after });

  it("狀態切成完成才算", () => {
    expect(completingItem(board("wip", 0.5), edit("s", "done"))).toMatchObject({ viaProgress: false, itemName: "打樣" });
    expect(completingItem(board("wip", 0.5), edit("s", "wip"))).toBeNull();
    expect(completingItem(board("done", null), edit("s", "done"))).toBeNull();
    // 進度本來就 100%(已視為完成),只是補狀態
    expect(completingItem(board("wip", 1), edit("s", "done"))).toBeNull();
  });

  it("進度填到 100% 也算", () => {
    expect(completingItem(board("wip", 0.5), edit("p", 1))).toMatchObject({ viaProgress: true, statusLabel: "Completed" });
    expect(completingItem(board("wip", 0.5), edit("p", 0.9))).toBeNull();
    expect(completingItem(board("done", 0.5), edit("p", 1))).toBeNull();
    expect(completingItem(board("wip", 1), edit("p", 1))).toBeNull();
  });
});
