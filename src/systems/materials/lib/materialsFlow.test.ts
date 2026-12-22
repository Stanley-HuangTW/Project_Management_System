import { describe, expect, it } from "vitest";
import {
  applyBuyerUpdate,
  bomLeafNeeds,
  bomRequestQty,
  canBuyerMove,
  canRequesterCancelLine,
  canRequesterEditLine,
  deriveRequestStatus,
  isIsoDate,
  progressOf,
  timeliness,
  validateRequest,
  type LineState,
} from "./materialsFlow";

const TODAY = "2026-12-22";
const base: LineState = { status: "PENDING", qty: 100, vendorId: null, vendorText: "", poNo: "", orderedAt: null, etaDate: null, receivedQty: 0, receivedAt: null, buyerNote: "" };

describe("狀態轉換", () => {
  it("正常主線都走得通;跳過的(待處理直接下單)也允許", () => {
    expect(canBuyerMove("PENDING", "QUOTING")).toBe(true);
    expect(canBuyerMove("PENDING", "ORDERED")).toBe(true);
    expect(canBuyerMove("ORDERED", "PARTIAL")).toBe(true);
    expect(canBuyerMove("PARTIAL", "RECEIVED")).toBe(true);
  });
  it("不能亂跳:已取消不能復活、待處理不能直接到貨、退回只能取消(等申請人)", () => {
    expect(canBuyerMove("CANCELED", "PENDING")).toBe(false);
    expect(canBuyerMove("PENDING", "RECEIVED")).toBe(false);
    expect(canBuyerMove("RETURNED", "ORDERED")).toBe(false);
    expect(canBuyerMove("RECEIVED", "ORDERED")).toBe(true);
  });
  it("申請人:草稿能改全部;送出後只能改被退回的;只能取消還沒下單的", () => {
    expect(canRequesterEditLine("DRAFT", "PENDING")).toBe(true);
    expect(canRequesterEditLine("IN_PROGRESS", "PENDING")).toBe(false);
    expect(canRequesterEditLine("IN_PROGRESS", "RETURNED")).toBe(true);
    expect(canRequesterCancelLine("PENDING")).toBe(true);
    expect(canRequesterCancelLine("ORDERED")).toBe(false);
  });
});

describe("applyBuyerUpdate", () => {
  it("下單要有廠商與預計到貨日;下單日預設今天", () => {
    expect(applyBuyerUpdate(base, "ORDERED", {}, TODAY)).toEqual({ ok: false, error: "下單要填廠商" });
    expect(applyBuyerUpdate(base, "ORDERED", { vendorText: "某廠" }, TODAY)).toEqual({ ok: false, error: "下單要填預計到貨日" });
    const r = applyBuyerUpdate(base, "ORDERED", { vendorId: "v1", etaDate: "2026-12-30", poNo: " PO-1 " }, TODAY);
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ status: "ORDERED", vendorId: "v1", etaDate: "2026-12-30", orderedAt: TODAY, poNo: "PO-1" }) });
  });
  it("日期格式不對", () => {
    expect(applyBuyerUpdate(base, "ORDERED", { vendorId: "v1", etaDate: "12/30" }, TODAY).ok).toBe(false);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-12-22")).toBe(true);
  });
  it("暫緩 / 退回 / 取消要填原因,原因記在 buyerNote", () => {
    expect(applyBuyerUpdate(base, "ON_HOLD", {}, TODAY)).toEqual({ ok: false, error: "改成「暫緩」要填原因" });
    const r = applyBuyerUpdate(base, "RETURNED", { reason: "規格不明" }, TODAY);
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ status: "RETURNED", buyerNote: "規格不明" }) });
  });
  it("部分到貨:已到數量要大於 0 且小於申請數量;已到貨自動補滿", () => {
    const ordered: LineState = { ...base, status: "ORDERED", vendorText: "某廠", etaDate: "2026-12-30" };
    expect(applyBuyerUpdate(ordered, "PARTIAL", { receivedQty: 0 }, TODAY).ok).toBe(false);
    expect(applyBuyerUpdate(ordered, "PARTIAL", { receivedQty: 100 }, TODAY).ok).toBe(false);
    const p = applyBuyerUpdate(ordered, "PARTIAL", { receivedQty: 40 }, TODAY);
    expect(p).toEqual({ ok: true, value: expect.objectContaining({ status: "PARTIAL", receivedQty: 40, receivedAt: TODAY }) });
    const done = applyBuyerUpdate(p.ok ? p.value : ordered, "RECEIVED", {}, TODAY);
    expect(done).toEqual({ ok: true, value: expect.objectContaining({ status: "RECEIVED", receivedQty: 100 }) });
  });
  it("到貨登錯改回已下單:到貨紀錄清掉", () => {
    const received: LineState = { ...base, status: "RECEIVED", vendorText: "某廠", etaDate: "2026-12-30", receivedQty: 100, receivedAt: TODAY };
    const r = applyBuyerUpdate(received, "ORDERED", {}, TODAY);
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ status: "ORDERED", receivedQty: 0, receivedAt: null }) });
  });
  it("不允許的轉換回錯誤", () => {
    expect(applyBuyerUpdate(base, "RECEIVED", {}, TODAY)).toEqual({ ok: false, error: "「待處理」不能直接改成「已到貨」" });
  });
});

describe("申請單狀態與進度", () => {
  const st = (...s: string[]) => s.map((status) => ({ status })) as { status: never }[];
  it("沒送出 = 草稿;都沒人動 = 已送出;有人動 = 處理中;全結束 = 完成;全取消 = 已取消", () => {
    expect(deriveRequestStatus(false, st("PENDING"))).toBe("DRAFT");
    expect(deriveRequestStatus(true, st("PENDING", "PENDING"))).toBe("SUBMITTED");
    expect(deriveRequestStatus(true, st("PENDING", "QUOTING"))).toBe("IN_PROGRESS");
    expect(deriveRequestStatus(true, st("RECEIVED", "CANCELED"))).toBe("DONE");
    expect(deriveRequestStatus(true, st("CANCELED", "CANCELED"))).toBe("CANCELED");
    expect(deriveRequestStatus(true, st("RECEIVED", "PENDING"))).toBe("IN_PROGRESS");
  });
  it("進度:取消的不算在總數裡", () => {
    expect(progressOf(st("PENDING", "QUOTING", "ORDERED", "PARTIAL", "RECEIVED", "CANCELED", "RETURNED"))).toEqual({
      total: 6,
      pending: 1,
      working: 2,
      ordered: 2,
      received: 1,
      canceled: 1,
    });
  });
  it("逾期 / 晚到", () => {
    expect(timeliness({ status: "PENDING", neededBy: "2026-12-01", etaDate: null }, TODAY)).toEqual({ overdue: true, late: false });
    expect(timeliness({ status: "ORDERED", neededBy: "2026-12-25", etaDate: "2026-12-28" }, TODAY)).toEqual({ overdue: false, late: true });
    expect(timeliness({ status: "RECEIVED", neededBy: "2026-12-01", etaDate: null }, TODAY)).toEqual({ overdue: false, late: false });
  });
});

describe("validateRequest", () => {
  const line = { name: "電阻", qty: 10 };
  it("標題必填;送出要有明細;每筆要有品名、數量大於 0", () => {
    expect(validateRequest({ title: " ", lines: [line] }, { submit: false })).toEqual({ ok: false, error: "請填申請事由 / 標題" });
    expect(validateRequest({ title: "x", lines: [] }, { submit: true })).toEqual({ ok: false, error: "至少要有一筆明細才能送出" });
    expect(validateRequest({ title: "x", lines: [] }, { submit: false }).ok).toBe(true);
    expect(validateRequest({ title: "x", lines: [{ name: "", qty: 1 }] }, { submit: true })).toEqual({ ok: false, error: "第 1 筆:請填品名(或選一個料號)" });
    expect(validateRequest({ title: "x", lines: [line, { name: "b", qty: 0 }] }, { submit: true })).toEqual({ ok: false, error: "第 2 筆:數量要大於 0" });
  });
  it("整理欄位:單位預設 pcs、數量四捨五入到 3 位、字串數量可以", () => {
    const r = validateRequest({ title: " 試產備料 ", urgent: true, neededBy: "2026-12-31", lines: [{ name: "a", qty: "1,000.12345", unit: " " }] }, { submit: true });
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ title: "試產備料", urgent: true, neededBy: "2026-12-31", lines: [expect.objectContaining({ qty: 1000.123, unit: "pcs" })] }) });
  });
  it("需求日格式不對", () => {
    expect(validateRequest({ title: "x", neededBy: "明天", lines: [line] }, { submit: true }).ok).toBe(false);
    expect(validateRequest({ title: "x", lines: [{ ...line, neededBy: "2026-13-01" }] }, { submit: true }).ok).toBe(false);
  });
});

describe("bomLeafNeeds", () => {
  const r = (id: string, parentId: string | null, name: string, qty: number, order = 0) => ({ id, parentId, name, vendor: "", partNumber: `PN-${id}`, qty, deliveryDate: null, order });
  it("只取葉節點,數量從最上層一路乘下來,路徑是上層名稱", () => {
    const needs = bomLeafNeeds([r("a", null, "主機板", 2), r("b", "a", "電阻", 3, 1), r("c", "a", "電容", 5, 0), r("d", null, "外殼", 1, 1)]);
    expect(needs.map((n) => [n.name, n.perUnitQty, n.path])).toEqual([
      ["電容", 10, "主機板"],
      ["電阻", 6, "主機板"],
      ["外殼", 1, ""],
    ]);
  });
  it("掛在不存在的上層或繞成圈的列不算", () => {
    const needs = bomLeafNeeds([r("a", null, "好的", 1), r("x", "ghost", "孤兒", 1), r("p", "q", "圈1", 1), r("q", "p", "圈2", 1)]);
    expect(needs.map((n) => n.name)).toEqual(["好的"]);
  });
  it("帶入數量 = 單台用量 × 台數;沒排台數當 1 台", () => {
    expect(bomRequestQty(6, 5)).toBe(30);
    expect(bomRequestQty(6, 0)).toBe(6);
  });
});
