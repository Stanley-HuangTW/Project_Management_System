import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** 瀏覽器的 cookie 罐:callback 回應的 Set-Cookie 放進來,之後的 server action 從這裡讀(跟瀏覽器一樣)。 */
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("@/shared/lib/session", () => ({
  requireSession: async () => ({ userId: "u1", role: "MEMBER" }),
  getSession: async () => ({ userId: "u1", role: "MEMBER" }),
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { activityTimeEntry: { findMany: async () => [] }, timeEntry: { findMany: async () => [] } },
}));
vi.mock("@/shared/actions/activityTime", () => ({ logActivityTime: vi.fn(), updateActivityTime: vi.fn() }));

import { fetchGoogleCalendarRange } from "@/lib/actions/googleCalendar";
import { GET as authCallback } from "./route";

const EVENTS = {
  items: [
    { id: "e1", summary: "週會", status: "confirmed", start: { dateTime: "2026-12-08T02:00:00Z" }, end: { dateTime: "2026-12-08T03:00:00Z" } },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const isCalendar = (input: unknown) => String(input).includes("/calendar/v3/");

beforeEach(() => {
  jar.clear();
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
  vi.stubEnv("APP_BASE_URL", "https://pm.example.com");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** 跑完這次呼叫(重試之間的等待用假計時器快轉)。 */
async function fetchWeek() {
  const pending = fetchGoogleCalendarRange("2026-12-07", "2026-12-13");
  await vi.runAllTimersAsync();
  return pending;
}

describe("授權完整流程:連結 → Google 轉回 callback → 回到工時頁讀行程", () => {
  /** 把 callback 回應的 Set-Cookie 放進 cookie 罐(瀏覽器收到轉址回應時做的事)。 */
  function storeCookiesOf(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const eq = pair.indexOf("=");
      // 刪除 cookie 的寫法:值是空的(加上過去的到期時間或 Max-Age=0)。
      if (pair.slice(eq + 1) === "" || /max-age=0/i.test(line)) jar.delete(pair.slice(0, eq));
      else jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }

  it("授權成功之後,第一次讀日曆就讀得到(不必重新整理)", async () => {
    // Google 換 token 與日曆 API 都用同一個假的 fetch;日曆 API 第一次還連不上。
    let calendarCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        if (isCalendar(input)) {
          calendarCalls++;
          if (calendarCalls === 1) throw new TypeError("fetch failed");
          return json(EVENTS);
        }
        return json({ access_token: "fresh-token", expires_in: 3599 }); // 換 token
      })
    );

    // 使用者在 Google 選好帳號、按同意:瀏覽器帶著 start 時存的 state / 回到哪一頁 cookie 打 callback。
    jar.set("google_oauth_state", "cal:abc");
    jar.set("google_oauth_return_to", "/timesheet");
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await authCallback(
      new NextRequest("https://pm.example.com/api/auth/google/callback?code=c&state=cal:abc", { headers: { cookie } })
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/timesheet");
    expect(new URL(res.headers.get("location")!).searchParams.get("googleCalendarAuth")).toBe("success");
    storeCookiesOf(res);
    expect(jar.get("google_calendar_token")).toBe("fresh-token");
    expect(jar.has("google_oauth_state")).toBe(false);

    // 回到工時頁,匯入視窗自動讀行程。
    const result = await fetchWeek();
    expect(result.status).toBe("ok");
    expect(calendarCalls).toBe(2);
  });
});
