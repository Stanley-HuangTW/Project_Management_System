import { describe, expect, it } from "vitest";
import { applyNreOption, nreOptionsFor, toDraftLines } from "./ExpenseLinesEditor";

const pcb = { title: "PCB 打樣", vendor: "甲廠", purpose: "三片", lines: toDraftLines([{ subject: "6360 材料費", amount: 100000, note: "PCB 製作" }]) };
const ce = { title: "CE 認證", vendor: "", purpose: "", lines: toDraftLines([{ subject: "委外認證費用", amount: 300000 }]) };
const empty = { title: "", vendor: "", purpose: "", lines: [{ subject: "", amount: "", note: "" }] };

describe("挑 NRE 項目帶入表單", () => {
  it("空白表單:名稱、廠商、事由、明細整個帶入", () => {
    expect(applyNreOption(empty, pcb, null, ["6360 材料費"])).toEqual(pcb);
  });

  it("換挑另一項:上一次帶進來沒改過的跟著換掉", () => {
    expect(applyNreOption(pcb, ce, pcb, ["委外認證費用"])).toEqual(ce);
  });

  it("自己打過的不蓋掉:只補明細第一列空著的科目與細部資訊,不在新類型清單的科目清掉", () => {
    const mine = { title: "我的名稱", vendor: "乙廠", purpose: "自己寫的", lines: [{ subject: "6313 旅費", amount: "500", note: "" }, { subject: "", amount: "20", note: "運費" }] };
    const next = applyNreOption(mine, pcb, null, ["6360 材料費"]);
    expect([next.title, next.vendor, next.purpose]).toEqual(["我的名稱", "乙廠", "自己寫的"]);
    expect(next.lines).toEqual([{ subject: "6360 材料費", amount: "500", note: "PCB 製作" }, { subject: "", amount: "20", note: "運費" }]);
  });
});

describe("看不到金額的人挑項目", () => {
  const hidden = (subject: string, note: string, title: string) => ({ title, vendor: "", purpose: "", lines: [{ subject, amount: "", note }] });

  it("打好的金額留著,換挑另一項時科目與細部資訊照樣跟著換", () => {
    const first = hidden("6360 材料費", "PCB 製作", "PCB 打樣");
    const typed = { ...first, lines: [{ ...first.lines[0], amount: "1200" }] };
    const next = applyNreOption(typed, hidden("6326 雜項購置", "治具", "治具"), first, ["6360 材料費", "6326 雜項購置"]);
    expect(next.title).toBe("治具");
    expect(next.lines).toEqual([{ subject: "6326 雜項購置", amount: "1200", note: "治具" }]);
  });
});

describe("挑選清單依階段篩選", () => {
  const phases = [
    { id: "evt1", groupId: "g-evt" },
    { id: "evt2", groupId: null },
  ];
  const options = [{ phaseId: "evt1" }, { phaseId: "evt2" }, { phaseId: null }];

  it("選了階段(分組)就列它的預算階段,加上涵蓋整個專案的", () => {
    expect(nreOptionsFor(options, phases, "g-evt", "evt2")).toEqual([{ phaseId: "evt1" }, { phaseId: null }]);
  });

  it("分組沒有對應的預算階段:看「預算階段」;都沒選就全部", () => {
    expect(nreOptionsFor(options, phases, "g-other", "evt2")).toEqual([{ phaseId: "evt2" }, { phaseId: null }]);
    expect(nreOptionsFor(options, phases, "", "")).toEqual(options);
  });
});
