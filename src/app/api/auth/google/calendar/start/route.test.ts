import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSession = vi.fn();
vi.mock("@/shared/lib/session", () => ({ getSession: () => getSession() }));

import { GET } from "./route";

const BASE = "https://pm.example.com";

beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("APP_BASE_URL", BASE);
});
afterEach(() => vi.unstubAllEnvs());

describe("連結 Google 日曆:開始", () => {
  it("沒登入:轉去登入頁,網址用 APP_BASE_URL(經過反向代理時 request.url 是內部的 localhost)", async () => {
    getSession.mockResolvedValue(null);
    const res = await GET(new NextRequest("https://localhost:3000/api/auth/google/calendar/start"));
    expect(res.headers.get("location")).toBe(`${BASE}/login`);
  });

  it("登入了:轉去 Google,授權完回來的位址是 APP_BASE_URL 的回呼網址,並記下 state 與要回到哪一頁", async () => {
    getSession.mockResolvedValue({ userId: "u1", role: "MEMBER" });
    const res = await GET(new NextRequest("https://localhost:3000/api/auth/google/calendar/start?returnTo=/timesheet"));
    const url = new URL(res.headers.get("location")!);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/google/callback`);
    expect(url.searchParams.get("state")).toMatch(/^cal:/);
    const cookies = res.headers.getSetCookie().join("\n");
    expect(decodeURIComponent(cookies)).toContain("google_oauth_state=cal:");
    expect(decodeURIComponent(cookies)).toContain("google_oauth_return_to=/timesheet");
  });
});
