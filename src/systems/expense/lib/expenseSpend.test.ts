import { describe, expect, it } from "vitest";
import { DEFAULT_SPEND_VIEW, canViewAnySpend, spendScope } from "./expenseSpend";

const base = { isAdmin: false, userId: "u", gmUserId: "gm", config: DEFAULT_SPEND_VIEW, leadsOrgIds: [] as string[], heldRoles: [] as { boardId: string; role: "PMD" | "TEAM_LEADER" | "SW_DM" }[] };

describe("專案花費誰看得到", () => {
  it("管理者、總經理看全部", () => {
    expect(spendScope({ ...base, isAdmin: true })).toEqual({ all: true });
    expect(spendScope({ ...base, userId: "gm" })).toEqual({ all: true });
  });
  it("預設:PMD 與 Project Leader 只看自己擔任角色的專案;其他角色、沒角色的看不到", () => {
    const s = spendScope({ ...base, heldRoles: [{ boardId: "b1", role: "PMD" }, { boardId: "b2", role: "TEAM_LEADER" }, { boardId: "b3", role: "SW_DM" }, { boardId: "b1", role: "TEAM_LEADER" }] });
    expect(s).toEqual({ all: false, boardIds: ["b1", "b2"] });
    expect(canViewAnySpend(s)).toBe(true);
    expect(canViewAnySpend(spendScope(base))).toBe(false);
  });
  it("管理者加選專案角色(例如 SW DM)後那個角色也看得到", () => {
    const s = spendScope({ ...base, config: { ...DEFAULT_SPEND_VIEW, roles: ["PMD", "TEAM_LEADER", "SW_DM"] }, heldRoles: [{ boardId: "b3", role: "SW_DM" }] });
    expect(s).toEqual({ all: false, boardIds: ["b3"] });
  });
  it("指定的組織單位主管、指定的人看全部", () => {
    expect(spendScope({ ...base, config: { ...DEFAULT_SPEND_VIEW, orgIds: ["rd"] }, leadsOrgIds: ["rd"] })).toEqual({ all: true });
    expect(spendScope({ ...base, config: { ...DEFAULT_SPEND_VIEW, orgIds: ["rd"] }, leadsOrgIds: ["qa"] })).toEqual({ all: false, boardIds: [] });
    expect(spendScope({ ...base, config: { ...DEFAULT_SPEND_VIEW, userIds: ["u"] } })).toEqual({ all: true });
  });
});
