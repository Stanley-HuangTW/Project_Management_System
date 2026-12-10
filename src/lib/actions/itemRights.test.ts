import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "MEMBER" as "ADMIN" | "SUPERVISOR" | "MEMBER",
  item: null as null | { boardId: string; groupId: string; cellValues: { columnId: string; value: unknown }[]; assignments: { userId: string }[] },
  access: { hasScheduleRole: false, disciplines: new Set<string>() },
  teamUserIds: new Set<string>(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    item: { findUnique: async () => state.item },
    column: { findMany: async () => [{ id: "person" }] },
  },
}));
vi.mock("@/shared/lib/session", () => ({ requireSession: async () => ({ userId: "u1", role: state.role }) }));
vi.mock("@/shared/lib/boardAccess", () => ({ requireItemBoardAccess: async () => "b1" }));
vi.mock("@/lib/groupRoleContext", () => ({
  loadGroupRoleContext: async () => ({ access: state.access, teamUserIds: state.teamUserIds }),
}));

import { getItemRights } from "./itemRights";

beforeEach(() => {
  state.role = "MEMBER";
  state.item = { boardId: "b1", groupId: "g1", cellValues: [], assignments: [] };
  state.access = { hasScheduleRole: false, disciplines: new Set() };
  state.teamUserIds = new Set();
});

describe("getItemRights", () => {
  it("沒有分組角色的成員:什麼分組權利都沒有", async () => {
    expect(await getItemRights("i1")).toEqual({ canStructure: false, hasScheduleRole: false, isAssignedToGroupDiscipline: false });
  });

  it("分組的 DM:有結構權(能新增也能改名稱),時程權沒有", async () => {
    state.access = { hasScheduleRole: false, disciplines: new Set(["SW"]) };
    expect(await getItemRights("i1")).toMatchObject({ canStructure: true, hasScheduleRole: false });
  });

  it("Team Leader / PMD:有時程權", async () => {
    state.access = { hasScheduleRole: true, disciplines: new Set(["SW", "HW"]) };
    expect(await getItemRights("i1")).toMatchObject({ canStructure: true, hasScheduleRole: true });
  });

  it("項目指派給他管的職能的組員:算 isAssignedToGroupDiscipline", async () => {
    state.access = { hasScheduleRole: false, disciplines: new Set(["SW"]) };
    state.teamUserIds = new Set(["warren"]);
    state.item!.assignments = [{ userId: "warren" }];
    expect((await getItemRights("i1")).isAssignedToGroupDiscipline).toBe(true);
    state.item!.assignments = [{ userId: "someone-else" }];
    expect((await getItemRights("i1")).isAssignedToGroupDiscipline).toBe(false);
  });

  it("找不到項目:全部都沒有", async () => {
    state.item = null;
    expect(await getItemRights("gone")).toEqual({ canStructure: false, hasScheduleRole: false, isAssignedToGroupDiscipline: false });
  });
});
