import { describe, expect, it } from "vitest";
import { asPickerUser, pickable, skipSuspendedSupervisors } from "./suspension";

describe("asPickerUser / pickable", () => {
  const at = new Date();
  const tony = asPickerUser({ id: "t", name: "Tony", suspendedAt: at });
  const amy = asPickerUser({ id: "a", name: "Amy", suspendedAt: null });

  it("停用的人名字後面標「(停用)」,不帶出停用時間", () => {
    expect(tony).toEqual({ id: "t", name: "Tony(停用)", suspended: true });
    expect(amy).toEqual({ id: "a", name: "Amy", suspended: false });
  });

  it("選單不列停用的人;已經選著的要留著", () => {
    expect(pickable([tony, amy]).map((u) => u.id)).toEqual(["a"]);
    expect(pickable([tony, amy], "t").map((u) => u.id)).toEqual(["t", "a"]);
  });
});

describe("skipSuspendedSupervisors", () => {
  const rows = [
    { id: "me", supervisorId: "boss" },
    { id: "boss", supervisorId: "director" },
    { id: "director", supervisorId: "gm" },
    { id: "gm", supervisorId: null },
  ];
  const supervisorOf = (list: typeof rows, id: string) => list.find((r) => r.id === id)?.supervisorId;

  it("停用的主管跳過,改由上一層", () => {
    expect(supervisorOf(skipSuspendedSupervisors(rows, new Set(["boss"])), "me")).toBe("director");
    expect(supervisorOf(skipSuspendedSupervisors(rows, new Set(["boss", "director"])), "me")).toBe("gm");
  });

  it("整條都停用就是沒有主管;沒有停用的人原樣回傳", () => {
    expect(supervisorOf(skipSuspendedSupervisors(rows, new Set(["boss", "director", "gm"])), "me")).toBeNull();
    expect(skipSuspendedSupervisors(rows, new Set())).toBe(rows);
  });
});
