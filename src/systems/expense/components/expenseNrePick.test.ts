import { describe, expect, it } from "vitest";
import { applyNreOption, applySubItem, clearSubItem, fromDraftLines, keepSubItem, nreMatchesLines, nreOptionsFor, toDraftLines } from "./ExpenseLinesEditor";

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

describe("子項:選了要留著,可以改回不指定", () => {
  const subjects = [{ code: "6360", name: "材料費", note: "" }];
  const pcbSub = { id: "s1", category: "PROTOTYPE" as const, name: "PCB 製作", subject: "6360 材料費", order: 0 };
  const blankLine = { subject: "", amount: "", note: "" };

  it("選子項記在那一列並帶入細部資訊;換子項時沒改過的名稱跟著換;改回不指定一起清掉", () => {
    const one = applySubItem(blankLine, pcbSub, subjects);
    expect(one).toEqual({ subject: "6360 材料費", amount: "", note: "PCB 製作", subItem: "PCB 製作" });
    expect(applySubItem(one, { name: "物料", subject: "6360 材料費" }, subjects).note).toBe("物料");
    expect(clearSubItem(one)).toEqual({ subject: "6360 材料費", amount: "", note: "" });
    expect(fromDraftLines([{ ...one, amount: "5" }])[0].subItem).toBe("PCB 製作");
  });

  it("換了會計科目,不在清單裡的子項拿掉", () => {
    const one = applySubItem(blankLine, pcbSub, subjects);
    expect(keepSubItem(one, [pcbSub])).toBe(one);
    expect(keepSubItem({ ...one, subject: "6326 雜項購置" }, [pcbSub]).subItem).toBeUndefined();
  });
});

describe("明細下面列哪些 NRE 項目", () => {
  const item = { subject: "6360 材料費", subItem: "PCB 製作" };
  const line = (subject: string, subItem?: string) => ({ subject, amount: "", note: "", ...(subItem ? { subItem } : {}) });

  it("明細沒選就全部;選了科目、子項只列相符的", () => {
    expect(nreMatchesLines(item, [line("")])).toBe(true);
    expect(nreMatchesLines(item, [line("6360 材料費")])).toBe(true);
    expect(nreMatchesLines(item, [line("6360 材料費", "物料")])).toBe(false);
    expect(nreMatchesLines(item, [line("6326 雜項購置")])).toBe(false);
    expect(nreMatchesLines(item, [line("6326 雜項購置"), line("6360 材料費", "PCB 製作")])).toBe(true);
  });

  it("項目沒標科目 / 子項的照大項列出", () => {
    expect(nreMatchesLines({ subject: "", subItem: "" }, [line("6360 材料費", "物料")])).toBe(true);
    expect(nreMatchesLines({ subject: "6360 材料費", subItem: "" }, [line("6360 材料費", "物料")])).toBe(true);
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
