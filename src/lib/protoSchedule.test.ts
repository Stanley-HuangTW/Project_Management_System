import { describe, expect, it } from "vitest";
import { MAX_PROTO_WEEKS, buildTimelineLayout, inclusiveIsoDays, mondayOfIso, type ProtoTimelineMachine } from "./protoSchedule";

const machine = (over: Partial<ProtoTimelineMachine> & { tasks: ProtoTimelineMachine["tasks"] }): ProtoTimelineMachine => ({
  phaseId: "p1",
  phaseName: "EVT",
  phaseColor: "#00c875",
  product: "A",
  unit: "SW",
  label: "A / EVT / SW #1",
  ...over,
});

describe("日期小工具", () => {
  it("週日算前一個週一;天數含頭尾", () => {
    expect(mondayOfIso("2026-12-21")).toBe("2026-12-21");
    expect(mondayOfIso("2026-12-27")).toBe("2026-12-21");
    expect(mondayOfIso("2027-01-01")).toBe("2026-12-28");
    expect(inclusiveIsoDays("2026-12-21", "2026-12-21")).toBe(1);
    expect(inclusiveIsoDays("2026-12-21", "2026-12-27")).toBe(7);
  });
});

describe("buildTimelineLayout", () => {
  it("週從最早任務那週的週一排到最晚任務結束那週;樣機列的起訖 = 任務最早 ~ 最晚", () => {
    const layout = buildTimelineLayout([
      machine({
        tasks: [
          { name: "T1", assignees: ["Amy"], startDate: "2026-12-23", endDate: "2026-12-30" },
          { name: "T2", assignees: [], startDate: "2027-01-05", endDate: "2027-01-12" },
        ],
      }),
    ]);
    expect(layout.weeks).toEqual(["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]);
    const [m, t1, t2] = layout.rows;
    expect(m).toMatchObject({ kind: "machine", start: "2026-12-23", end: "2027-01-12", taskCount: 2, fromWeek: 0, toWeek: 3 });
    expect(t1).toMatchObject({ kind: "task", fromWeek: 0, toWeek: 1, days: 8 });
    expect(t2).toMatchObject({ fromWeek: 2, toWeek: 3 });
    expect(layout.months.map((x) => [x.label, x.span])).toEqual([["2026-12", 2], ["2027-01", 2]]);
    expect(layout.undated).toBe(0);
    expect(layout.truncated).toBe(false);
  });

  it("沒有日期的任務畫不出長條,算進 undated;全部都沒日期就沒有週", () => {
    const layout = buildTimelineLayout([machine({ tasks: [{ name: "T", assignees: [], startDate: null, endDate: null }] })]);
    expect(layout.weeks).toEqual([]);
    expect(layout.undated).toBe(1);
    expect(layout.rows[0]).toMatchObject({ start: null, fromWeek: null, toWeek: null });
    expect(layout.rows[1]).toMatchObject({ fromWeek: null });
  });

  it("沒有任務的樣機照樣有一列", () => {
    const layout = buildTimelineLayout([machine({ tasks: [] })]);
    expect(layout.rows).toHaveLength(1);
    expect(layout.rows[0]).toMatchObject({ kind: "machine", taskCount: 0 });
  });

  it("超過兩年只畫到兩年,長條截在範圍內,超出範圍的沒有長條", () => {
    const layout = buildTimelineLayout([
      machine({
        tasks: [
          { name: "early", assignees: [], startDate: "2026-01-05", endDate: "2026-01-09" },
          { name: "late", assignees: [], startDate: "2029-01-01", endDate: "2029-01-05" },
          { name: "long", assignees: [], startDate: "2026-06-01", endDate: "2029-01-05" },
        ],
      }),
    ]);
    expect(layout.weeks).toHaveLength(MAX_PROTO_WEEKS);
    expect(layout.truncated).toBe(true);
    const byName = Object.fromEntries(layout.rows.map((r) => [r.name, r]));
    expect(byName.late).toMatchObject({ fromWeek: null, toWeek: null });
    expect(byName.long.toWeek).toBe(MAX_PROTO_WEEKS - 1);
  });
});
