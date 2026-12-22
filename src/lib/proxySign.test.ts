import { describe, expect, it, vi } from "vitest";

const users = new Map<string, { name: string; suspendedAt: Date | null }>([
  ["tony", { name: "Tony", suspendedAt: new Date() }],
  ["amy", { name: "Amy", suspendedAt: null }],
]);
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { user: { findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null } },
}));

import { resolveProxySign, withProxyNote } from "./proxySign";

const admin = { userId: "boss", name: "Boss", role: "ADMIN" as const };

describe("停用帳號的代簽", () => {
  it("沒指定代誰、或就是自己 → 照一般簽核", async () => {
    expect(await resolveProxySign(admin, undefined)).toEqual({ proxy: null });
    expect(await resolveProxySign(admin, "boss")).toEqual({ proxy: null });
  });

  it("只有管理者能代簽,而且只能代停用的人", async () => {
    expect(await resolveProxySign({ ...admin, role: "MEMBER" }, "tony")).toHaveProperty("error");
    expect(await resolveProxySign(admin, "amy")).toHaveProperty("error");
    expect(await resolveProxySign(admin, "nobody")).toHaveProperty("error");
  });

  it("代簽註記寫明誰代簽、原簽核人是誰", async () => {
    const result = await resolveProxySign(admin, "tony");
    expect(result).toMatchObject({ proxy: { userId: "tony", name: "Tony" } });
    if (!("proxy" in result) || !result.proxy) throw new Error("expected proxy");
    expect(withProxyNote("已確認", result.proxy)).toBe("已確認 〔管理者「Boss」代簽:原簽核人 Tony 帳號已停用〕");
    expect(withProxyNote("", result.proxy)).toBe(result.proxy.note);
    expect(withProxyNote("原因", null)).toBe("原因");
  });
});
