import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "ADMIN" as "ADMIN" | "MEMBER",
  existing: null as { category: string; subject: string | null } | null,
  created: [] as { data: { category: string; name: string; subject: string | null } }[],
  updated: [] as { data: { category: string; name: string; subject: string | null } }[],
  duplicate: false,
}));

vi.mock("@/shared/lib/session", () => ({ requireSession: async () => ({ userId: "u1", role: state.role }) }));
vi.mock("@/shared/lib/activityLog", () => ({ logAudit: async () => undefined }));
vi.mock("@/shared/lib/expenseSubjectsServer", () => ({
  loadAllSubjectDefs: async () => ({
    PROTO: [{ code: "6360", name: "材料費", note: "" }],
    EQUIPMENT: [{ code: "6360", name: "材料費", note: "" }, { code: "6117", name: "廣告費", note: "" }],
    TOOLING: [],
    THIRD_PARTY: [
      { code: "6390-01", name: "勞務費(申報扣繳)", note: "" },
      { code: "", name: "委外認證費用", note: "", category: "CERTIFICATION" },
    ],
    TRAVEL: [],
  }),
}));
vi.mock("@/shared/lib/nreSubItemsServer", () => ({ loadNreSubItems: async () => [] }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    nreSubItem: {
      findUnique: async () => state.existing,
      findFirst: async (args: { where?: { name?: string } }) => (state.duplicate && args.where?.name ? { id: "dup" } : null),
      create: async (args: { data: { category: string; name: string; subject: string | null } }) => {
        state.created.push(args);
        return { id: "new" };
      },
      update: async (args: { data: { category: string; name: string; subject: string | null } }) => void state.updated.push(args),
    },
  },
}));

import { saveNreSubItem } from "./nreSubItems";

beforeEach(() => {
  state.role = "ADMIN";
  state.existing = null;
  state.created = [];
  state.updated = [];
  state.duplicate = false;
});

describe("saveNreSubItem:子項掛在會計科目底下,科目要從費用申請那一類的清單選", () => {
  it("只有管理者可以改", async () => {
    state.role = "MEMBER";
    await expect(saveNreSubItem({ type: "EQUIPMENT", name: "x", subject: "" })).rejects.toThrow("只有管理者");
  });

  it("科目在那一類的清單裡就存;沒有指定科目(空白)也行", async () => {
    expect(await saveNreSubItem({ type: "EQUIPMENT", name: "市場宣傳", subject: "6117 廣告費" })).toEqual({ id: "new" });
    expect(await saveNreSubItem({ type: "EQUIPMENT", name: "RD 測試用設備", subject: "" })).toEqual({ id: "new" });
    expect(state.created.map((c) => [c.data.category, c.data.name, c.data.subject])).toEqual([
      ["EQUIPMENT", "市場宣傳", "6117 廣告費"],
      ["EQUIPMENT", "RD 測試用設備", null],
    ]);
  });

  it("科目不在那一類的清單裡(亂打、或是別類的)不能存", async () => {
    expect(await saveNreSubItem({ type: "EQUIPMENT", name: "x", subject: "9999 亂打" })).toEqual({ error: "會計科目要從費用申請設定頁那一類的科目清單裡選" });
    expect(await saveNreSubItem({ type: "PROTO", name: "x", subject: "6117 廣告費" })).toEqual({ error: "會計科目要從費用申請設定頁那一類的科目清單裡選" });
    expect(state.created).toHaveLength(0);
  });

  it("D 委外與認證:科目記在「驗證與認證」的子項存成委外認證,其他是委外設計(類別由伺服器判斷)", async () => {
    await saveNreSubItem({ type: "THIRD_PARTY", name: "CE 認證", subject: "委外認證費用" });
    await saveNreSubItem({ type: "THIRD_PARTY", name: "韌體外包", subject: "6390-01 勞務費(申報扣繳)" });
    await saveNreSubItem({ type: "THIRD_PARTY", name: "外部工時", subject: "" });
    expect(state.created.map((c) => c.data.category)).toEqual(["CERTIFICATION", "COMMISSIONED", "COMMISSIONED"]);
  });

  it("科目沒改(清單後來改過、舊的科目不在清單了)只改名稱還是可以存", async () => {
    state.existing = { category: "EQUIPMENT", subject: "6326 雜項購置" };
    expect(await saveNreSubItem({ id: "s1", type: "EQUIPMENT", name: "改名", subject: "6326 雜項購置" })).toEqual({ id: "s1" });
    expect(state.updated).toHaveLength(1);
  });

  it("同一個科目底下不能有兩個同名的子項", async () => {
    state.duplicate = true;
    expect(await saveNreSubItem({ type: "PROTO", name: "物料", subject: "6360 材料費" })).toEqual({ error: "這個科目底下已經有同名的子項了" });
    expect(state.created).toHaveLength(0);
  });

  it("修改時不能換類型;費用內容說明必填", async () => {
    state.existing = { category: "EQUIPMENT", subject: null };
    expect(await saveNreSubItem({ id: "s1", type: "TOOLING", name: "x", subject: "" })).toEqual({ error: "子項的類別不能改,請新增一個、刪掉舊的" });
    expect(await saveNreSubItem({ type: "EQUIPMENT", name: "  ", subject: "" })).toEqual({ error: "請填費用內容說明" });
  });
});
