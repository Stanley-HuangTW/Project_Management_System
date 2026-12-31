import { describe, expect, it } from "vitest";
import { dueOccurrence, isArchiveDate, nextOccurrence, occurrenceDate, type ArchiveSchedule } from "./archiveSchedule";

const every2Weeks: ArchiveSchedule = {
  enabled: true,
  every: 2,
  unit: "WEEK",
  startDate: "2027-01-04",
  hour: 3,
  minute: 30,
};

describe("occurrenceDate", () => {
  it("每 N 週跨月", () => {
    expect(occurrenceDate("2027-01-25", "WEEK", 4, 1)).toBe("2027-02-22");
  });
  it("按月:沒有那一天用月底,下個月回到原本的日子", () => {
    expect(occurrenceDate("2027-01-31", "MONTH", 1, 1)).toBe("2027-02-28");
    expect(occurrenceDate("2027-01-31", "MONTH", 1, 2)).toBe("2027-03-31");
  });
  it("按年:2/29 在平年用 2/28", () => {
    expect(occurrenceDate("2028-02-29", "YEAR", 1, 1)).toBe("2029-02-28");
  });
});

describe("dueOccurrence / nextOccurrence", () => {
  it("第一次的時間還沒到不做", () => {
    expect(dueOccurrence(every2Weeks, "2027-01-04 03:29:59", null)).toBeNull();
    expect(nextOccurrence(every2Weeks, "2027-01-04 03:29:59")).toBe("2027-01-04 03:30");
  });
  it("時間到了做一次,同一輪不重複", () => {
    expect(dueOccurrence(every2Weeks, "2027-01-04 03:30:00", null)).toBe("2027-01-04");
    expect(dueOccurrence(every2Weeks, "2027-01-10 12:00:00", "2027-01-04")).toBeNull();
    expect(dueOccurrence(every2Weeks, "2027-01-18 04:00:00", "2027-01-04")).toBe("2027-01-18");
  });
  it("伺服器停過好幾輪,只補最近那一次", () => {
    expect(dueOccurrence(every2Weeks, "2027-03-20 00:00:00", "2027-01-04")).toBe("2027-03-15");
  });
  it("沒啟用、沒有起算日不做", () => {
    expect(dueOccurrence({ ...every2Weeks, enabled: false }, "2027-02-01 00:00:00", null)).toBeNull();
    expect(dueOccurrence({ ...every2Weeks, startDate: null }, "2027-02-01 00:00:00", null)).toBeNull();
  });
});

describe("isArchiveDate", () => {
  it("擋掉不存在的日期", () => {
    expect(isArchiveDate("2027-02-28")).toBe(true);
    expect(isArchiveDate("2027-02-30")).toBe(false);
    expect(isArchiveDate("")).toBe(false);
  });
});
