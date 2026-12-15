import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "MEMBER",
  existing: null as { category: string; subject: string | null } | null,
  created: [] as unknown[],
  updated: [] as unknown[],
}));

vi.mock("@/shared/lib/session", () => ({ requireSession: async () => ({ userId: "u1", role: state.role }) }));
vi.mock("@/shared/lib/activityLog", () => ({ logAudit: async () => undefined }));
vi.mock("@/shared/lib/expenseSubjectsServer", () => ({
  loadAllSubjectDefs: async () => ({
    PROTO: [{ code: "6360", name: "材料費", note: "" }],
    EQUIPMENT: [{ code: "6360", name: "材料費", note: "" }, { code: "6117", name: "廣告費", note: "" }],
    TOOLING: [],
    THIRD_PARTY: [{ code: "", name: "委外認證費用", note: "" }],
    TRAVEL: [],
  }),
}));
vi.mock("@/shared/lib/nreSubItemsServer", () => ({ loadNreSubItems: async () => [] }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    nreSubItem: {
      findUnique: async () => state.existing,
      findFirst: async () => null,
      create: async (args: unknown) => {
        state.created.push(args);
        return { id: "new" };
      },
      update: async (args: unknown) => void state.updated.push(args),
    },
  },
}));

import { saveNreSubItem } from "./nreSubItems";

beforeEach(() => {
  state.role = "ADMIN";
  state.existing = null;
  state.created = [];
  state.updated = [];
});

describe("saveNreSubItem:子項的會計科目要從費用申請那一類的清單選", () => {
  it("只有管理者可以改", async () => {
    state.role = "MEMBER";
    await expect(saveNreSubItem({ category: "EQUIPMENT", name: "x", subject: "" })).rejects.toThrow("只有管理者");
  });

  it("科目在那一類的清單裡就存;沒有固定科目(空白)也行", async () => {
    expect(await saveNreSubItem({ category: "EQUIPMENT", name: "市場宣傳", subject: "6117 廣告費" })).toEqual({ id: "new" });
    expect(await saveNreSubItem({ category: "EQUIPMENT", name: "RD 測試用設備", subject: "" })).toEqual({ id: "new" });
    expect(state.created).toHaveLength(2);
  });

  it("科目不在那一類的清單裡(亂打、或是別類的)不能存", async () => {
    expect(await saveNreSubItem({ category: "EQUIPMENT", name: "x", subject: "9999 亂打" })).toEqual({ error: "會計科目要從費用申請設定頁那一類的科目清單裡選" });
    expect(await saveNreSubItem({ category: "PROTOTYPE", name: "x", subject: "6117 廣告費" })).toEqual({ error: "會計科目要從費用申請設定頁那一類的科目清單裡選" });
    expect(state.created).toHaveLength(0);
  });

  it("委外認證的科目看的是 D 委外與認證那一類的清單", async () => {
    expect(await saveNreSubItem({ category: "CERTIFICATION", name: "委外認證費用", subject: "委外認證費用" })).toEqual({ id: "new" });
  });

  it("科目沒改(清單後來改過、舊的科目不在清單了)只改名稱還是可以存", async () => {
    state.existing = { category: "EQUIPMENT", subject: "6326 雜項購置" };
    expect(await saveNreSubItem({ id: "s1", category: "EQUIPMENT", name: "改名", subject: "6326 雜項購置" })).toEqual({ id: "s1" });
    expect(state.updated).toHaveLength(1);
  });

  it("研發人力工時沒有子項;類別不能改", async () => {
    expect((await saveNreSubItem({ category: "LABOUR", name: "x", subject: "" })).error).toContain("研發人力工時沒有子項");
    state.existing = { category: "EQUIPMENT", subject: null };
    expect(await saveNreSubItem({ id: "s1", category: "TOOLING", name: "x", subject: "" })).toEqual({ error: "子項的類別不能改,請新增一個、刪掉舊的" });
  });
});
