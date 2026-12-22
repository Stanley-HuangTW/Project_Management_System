import { describe, expect, it } from "vitest";
import { actorNameOf, canEditMasterData, effectiveMaterialsRole, partKeyOf, validatePart, validateVendor, vendorDisplayCode } from "./materials";

describe("角色", () => {
  it("管理者等同物料管理;其他人看 materialsRole;沒有 = 不能進", () => {
    expect(effectiveMaterialsRole({ role: "ADMIN", materialsRole: null })).toBe("MANAGER");
    expect(effectiveMaterialsRole({ role: "MEMBER", materialsRole: "BUYER" })).toBe("BUYER");
    expect(effectiveMaterialsRole({ role: "MEMBER", materialsRole: null })).toBeNull();
  });
  it("料號與廠商只有採購與物料管理能改", () => {
    expect(canEditMasterData("REQUESTER")).toBe(false);
    expect(canEditMasterData("BUYER")).toBe(true);
    expect(canEditMasterData("MANAGER")).toBe(true);
    expect(canEditMasterData(null)).toBe(false);
  });
});

describe("actorNameOf", () => {
  it("代理人代操作時標出代理人;本人操作就是自己的名字", () => {
    expect(actorNameOf({ name: "王小明" })).toBe("王小明");
    expect(actorNameOf({ name: "王小明", delegation: true, impersonatorName: "李大華" })).toBe("王小明(代理人 李大華 代)");
    expect(actorNameOf({ name: "王小明", impersonatorName: "管理者" })).toBe("王小明");
  });
});

describe("partKeyOf", () => {
  it("去空白、併空白、轉大寫", () => {
    expect(partKeyOf("  ab-01 ")).toBe("AB-01");
    expect(partKeyOf("ab  01")).toBe("AB 01");
    expect(partKeyOf("AB-01")).toBe(partKeyOf("ab-01"));
  });
});

describe("validatePart", () => {
  it("只填必填欄位:其他給預設值", () => {
    const r = validatePart({ partNo: " r-100 ", name: "電阻" });
    expect(r).toEqual({
      ok: true,
      value: expect.objectContaining({ partNo: "r-100", partKey: "R-100", name: "電阻", unit: "pcs", currency: "TWD", refPrice: null, leadTimeDays: null, moq: null, active: true }),
    });
  });
  it("缺料號或品名", () => {
    expect(validatePart({ partNo: " ", name: "x" })).toEqual({ ok: false, error: "請填料號" });
    expect(validatePart({ partNo: "a", name: "" })).toEqual({ ok: false, error: "請填品名" });
  });
  it("數字欄位:空白是 null、字串數字可以、負數與小數整數欄位不行", () => {
    const ok = validatePart({ partNo: "a", name: "b", refPrice: "1,234.56789", leadTimeDays: "14", moq: 100 });
    expect(ok.ok && ok.value.refPrice).toBe(1234.5679);
    expect(ok.ok && ok.value.leadTimeDays).toBe(14);
    expect(validatePart({ partNo: "a", name: "b", refPrice: -1 }).ok).toBe(false);
    expect(validatePart({ partNo: "a", name: "b", leadTimeDays: 1.5 })).toEqual({ ok: false, error: "交期(天)必須是整數" });
    expect(validatePart({ partNo: "a", name: "b", moq: "abc" }).ok).toBe(false);
  });
  it("幣別不分大小寫,不認得的不行", () => {
    const ok = validatePart({ partNo: "a", name: "b", currency: "usd" });
    expect(ok.ok && ok.value.currency).toBe("USD");
    expect(validatePart({ partNo: "a", name: "b", currency: "ABC" }).ok).toBe(false);
  });
  it("太長的料號不行", () => {
    expect(validatePart({ partNo: "x".repeat(61), name: "b" }).ok).toBe(false);
  });
});

describe("validateVendor", () => {
  it("名稱必填;代號可空", () => {
    expect(validateVendor({ name: "" })).toEqual({ ok: false, error: "請填廠商名稱" });
    const r = validateVendor({ name: " 台灣電子 ", code: " " });
    expect(r.ok && r.value.name).toBe("台灣電子");
    expect(r.ok && r.value.code).toBeNull();
  });
  it("Email 格式", () => {
    expect(validateVendor({ name: "a", email: "no-at" })).toEqual({ ok: false, error: "Email 格式不正確" });
    expect(validateVendor({ name: "a", email: "x@y.com" }).ok).toBe(true);
  });
  it("廠商代號:自訂優先,否則流水號", () => {
    expect(vendorDisplayCode({ code: "TW01", number: 3 })).toBe("TW01");
    expect(vendorDisplayCode({ code: null, number: 3 })).toBe("V0003");
  });
});
