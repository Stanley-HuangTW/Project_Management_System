import { describe, expect, it } from "vitest";
import { planSigners } from "@/lib/gateSigners";
import { carryOverBlockers, traceBlockers, traceMissing, type TraceLike } from "@/lib/traceability";

describe("planSigners", () => {
  it("補上缺的、拿掉換掉且還沒表態的、簽過的留著", () => {
    const plan = planSigners(
      [
        { userId: "manual", required: false, decision: null },
        { userId: "both", required: false, decision: null },
        { userId: "left", required: true, decision: null },
        { userId: "signed", required: true, decision: "APPROVED" },
      ],
      ["both", "new", "new"]
    );
    expect(plan).toEqual({ add: ["new"], require: ["both"], remove: ["left"], release: ["signed"] });
  });
});

const full: TraceLike = { requirement: "連接器振動鬆脫", failureMode: "瞬斷", countermeasure: "卡扣與防呆", verification: "振動測試", acceptance: "無瞬斷", ownerId: "u1", gateId: "g1", status: "CLOSED" };

describe("追溯表", () => {
  it("任何一格空白都算沒填齊", () => {
    expect(traceMissing(full)).toEqual([]);
    expect(traceMissing({ ...full, acceptance: " ", ownerId: null })).toEqual(["允收標準", "負責人"]);
  });
  it("沒填齊或未結案擋放行", () => {
    expect(traceBlockers([full])).toEqual([]);
    expect(traceBlockers([{ ...full, status: "OPEN" }, { ...full, failureMode: "" }])).toEqual(["追溯表有 1 列沒填齊", "追溯表有 1 列未結案"]);
  });
  it("未結的選填條件要有負責人與期限", () => {
    const c = { required: false, met: false, ownerId: "u1", dueDate: "2027-01-01" };
    expect(carryOverBlockers([c, { ...c, required: true, ownerId: null }, { ...c, met: true, dueDate: null }])).toEqual([]);
    expect(carryOverBlockers([{ ...c, dueDate: null }])).toHaveLength(1);
  });
});
