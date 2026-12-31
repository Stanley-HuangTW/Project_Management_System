import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const db = vi.hoisted(() => ({
  activityTimeEntry: { findMany: vi.fn(), findFirst: vi.fn() },
  timeEntry: { findMany: vi.fn(), findFirst: vi.fn() },
  item: { findFirst: vi.fn() },
}));
const writes = vi.hoisted(() => ({
  logActivityTime: vi.fn(),
  updateActivityTime: vi.fn(),
  logTime: vi.fn(),
  updateTimeEntry: vi.fn(),
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: db }));
vi.mock("../../shared/actions/activityTime", () => ({
  logActivityTime: writes.logActivityTime,
  updateActivityTime: writes.updateActivityTime,
}));
vi.mock("./timeEntry", () => ({ logTime: writes.logTime, updateTimeEntry: writes.updateTimeEntry }));

import { fetchGoogleCalendarRange, importGoogleCalendarEvents } from "./googleCalendar";

const EVENTS = {
  items: [
    { id: "e1", summary: "週會", status: "confirmed", start: { dateTime: "2026-12-08T02:00:00Z" }, end: { dateTime: "2026-12-08T03:00:00Z" } },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  jar.clear();
  for (const fn of Object.values(writes)) fn.mockReset().mockResolvedValue({});
  db.activityTimeEntry.findMany.mockReset().mockResolvedValue([]);
  db.activityTimeEntry.findFirst.mockReset().mockResolvedValue(null);
  db.timeEntry.findMany.mockReset().mockResolvedValue([]);
  db.timeEntry.findFirst.mockReset().mockResolvedValue(null);
  db.item.findFirst.mockReset().mockResolvedValue({ id: "item1" });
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

describe("fetchGoogleCalendarRange", () => {
  it("沒有授權 cookie:要重新連結;連 Google 登入都沒設定:告訴管理者", async () => {
    expect(await fetchWeek()).toEqual({ status: "needsAuth" });
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    expect(await fetchWeek()).toEqual({ status: "notConfigured" });
  });

  it("有授權:列出行程", async () => {
    jar.set("google_calendar_token", "tok");
    vi.stubGlobal("fetch", vi.fn(async () => json(EVENTS)));
    const result = await fetchWeek();
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.rows.map((r) => r.title)).toEqual(["週會"]);
  });

  it("剛授權完第一次連不上 Google(逾時、連線被重設):自己重試,使用者不會看到失敗", async () => {
    jar.set("google_calendar_token", "tok");
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockRejectedValueOnce(Object.assign(new Error("timeout"), { name: "TimeoutError" }))
      .mockResolvedValueOnce(json(EVENTS));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchWeek();
    expect(result.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("Google 暫時出錯(503、429)也重試", async () => {
    jar.set("google_calendar_token", "tok");
    const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 429)).mockResolvedValueOnce(json(EVENTS));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchWeek()).status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("一直連不上:試完三次才說連不上 Google(畫面有重試鈕)", async () => {
    jar.set("google_calendar_token", "tok");
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchWeek()).toEqual({ status: "error", message: "連不上 Google,請稍後再試" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("401:授權過期,清掉 cookie 請重新連結,不重試", async () => {
    jar.set("google_calendar_token", "tok");
    const fetchMock = vi.fn(async () => json({}, 401));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchWeek()).toEqual({ status: "needsAuth" });
    expect(jar.has("google_calendar_token")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("403:重試也一樣,不重試,直接說明原因", async () => {
    jar.set("google_calendar_token", "tok");
    const fetchMock = vi.fn(async () => json({ error: { errors: [{ reason: "accessNotConfigured" }] } }, 403));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchWeek()).status).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("匯入時掛到風險 / 議題 / 工作項", () => {
  const event = {
    externalId: "gcal:e1",
    title: "NRE discussion",
    date: "2026-12-28",
    startMinute: 840,
    hours: 3,
    categoryId: "cat",
    boardId: "board1",
  };

  it("掛到工作項:記成工作項工時,帶行程識別", async () => {
    expect(await importGoogleCalendarEvents([{ ...event, itemId: "item1" }])).toEqual({ created: 1, updated: 0, failed: [] });
    expect(writes.logTime).toHaveBeenCalledWith("item1", "2026-12-28", 3, "NRE discussion", undefined, 840, null, null, "gcal:e1");
    expect(writes.logActivityTime).not.toHaveBeenCalled();
  });

  it("工作項不在選的專案裡:不建立", async () => {
    db.item.findFirst.mockResolvedValue(null);
    const result = await importGoogleCalendarEvents([{ ...event, itemId: "other" }]);
    expect(result).toMatchObject({ created: 0 });
    expect(writes.logTime).not.toHaveBeenCalled();
  });

  it("掛到風險 / 議題:記成會議與其他並連結", async () => {
    await importGoogleCalendarEvents([{ ...event, riskEntryId: "risk1" }]);
    expect(writes.logActivityTime).toHaveBeenCalledWith(
      expect.objectContaining({ boardId: "board1", riskEntryId: "risk1", externalId: "gcal:e1" })
    );
  });

  it("匯入過、掛在工作項的:只改時間,不重複建立", async () => {
    db.timeEntry.findFirst.mockResolvedValue({ id: "t1", itemId: "item1", note: "我改過的備註" });
    expect(await importGoogleCalendarEvents([event])).toEqual({ created: 0, updated: 1, failed: [] });
    expect(writes.updateTimeEntry).toHaveBeenCalledWith("t1", {
      date: "2026-12-28",
      hours: 3,
      startMinute: 840,
      itemId: "item1",
      note: "我改過的備註",
    });
    expect(writes.logActivityTime).not.toHaveBeenCalled();
  });
});
