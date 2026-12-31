"use server";

import { cookies } from "next/headers";
import { prisma } from "@/shared/lib/prisma";
import { requireSession } from "@/shared/lib/session";
import { GOOGLE_CALENDAR_TOKEN_COOKIE } from "@/lib/googleAuth";
import {
  explainGoogleForbidden,
  isValidExternalId,
  toCandidates,
  validateCalendarRange,
  type CalendarCandidate,
  type GoogleEvent,
} from "@/shared/lib/googleCalendar";
import { addDaysIso, isValidIsoDate } from "@/shared/lib/timesheet";
import { validateStartMinute } from "@/shared/lib/timeOfDay";
import { logActivityTime, updateActivityTime } from "../../shared/actions/activityTime";
import { accessibleBoardWhere } from "@/shared/lib/boardAccess";
import { riskLinkTag } from "@/shared/lib/riskRegister";
import { logTime, updateTimeEntry } from "./timeEntry";

/** 清單上的一列:Google 的行程,加上它在工時裡的狀態。 */
export type CalendarImportRow = CalendarCandidate & {
  /** new = 還沒匯入;imported = 匯入過、時間沒變;changed = 匯入過、日曆上的時間後來改了。 */
  state: "new" | "imported" | "changed";
  /** 匯入過的那一筆工時。 */
  entryId: string | null;
};

export type CalendarRangeResult =
  | {
      status: "ok";
      rows: CalendarImportRow[];
      /** Google 還有更多行程沒抓進來(一次最多 500 筆),請使用者縮小區間。 */
      truncated: boolean;
    }
  /** 還沒授權,或授權過期了。 */
  | { status: "needsAuth" }
  /** 伺服器沒設 Google 登入(GOOGLE_CLIENT_ID),要請管理者設定。 */
  | { status: "notConfigured" }
  /** reauthorize = 重試沒用,要請使用者重新連結(例如授權時沒勾到讀日曆的權限)。 */
  | { status: "error"; message: string; reauthorize?: boolean };

/** Google Calendar API 的位址;測試(假的 Google)或走代理時可以用 GOOGLE_CALENDAR_API_BASE 換掉。 */
const API_BASE = () => (process.env.GOOGLE_CALENDAR_API_BASE || "https://www.googleapis.com").replace(/\/+$/, "");

/** 一次最多抓進來幾個行程;也是一次最多匯入的上限。 */
const MAX_EVENTS = 500;

/** 連 Google 失敗(連不上、逾時、Google 暫時出錯 5xx / 429)時最多試幾次、每次最多等多久。 */
const GOOGLE_FETCH_ATTEMPTS = 3;
const GOOGLE_FETCH_TIMEOUT_MS = 10_000;

/**
 * 呼叫 Google Calendar API。剛授權完的第一次呼叫最容易碰到「連不上」(第一次連 www.googleapis.com 要多做 DNS 與
 * TLS、公司網路偶爾逾時),放著不管就是使用者看到失敗、重新整理一次才好——所以暫時性的失敗在伺服器這邊自己重試,
 * 不要丟給使用者。401 / 403 這類「重試也一樣」的不重試。
 */
async function fetchGoogle(url: URL, token: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= GOOGLE_FETCH_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
      });
      if ((response.status >= 500 || response.status === 429) && attempt < GOOGLE_FETCH_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < GOOGLE_FETCH_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
  throw lastError;
}

/**
 * 抓 from 到 to(含頭尾,台灣時間)的 Google 日曆行程——一週、一個月或自訂的區間,區間長度的上限見 validateCalendarRange。
 *
 * 授權是瀏覽器裡的暫存 cookie(約一小時),系統不存 Google 帳號、密碼或任何憑證;
 * 沒有或過期就回 needsAuth,畫面請使用者重新授權。
 */
export async function fetchGoogleCalendarRange(from: string, to: string): Promise<CalendarRangeResult> {
  const session = await requireSession();
  const invalid = validateCalendarRange(from, to);
  if (invalid) return { status: "error", message: invalid };

  const store = await cookies();
  const token = store.get(GOOGLE_CALENDAR_TOKEN_COOKIE)?.value;
  if (!token) return process.env.GOOGLE_CLIENT_ID ? { status: "needsAuth" } : { status: "notConfigured" };

  const url = new URL(`${API_BASE()}/calendar/v3/calendars/primary/events`);
  url.searchParams.set("timeMin", new Date(`${from}T00:00:00+08:00`).toISOString());
  url.searchParams.set("timeMax", new Date(`${addDaysIso(to, 1)}T00:00:00+08:00`).toISOString());
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", String(MAX_EVENTS));
  url.searchParams.set("fields", "nextPageToken,items(id,summary,status,eventType,htmlLink,start,end,attendees(self,responseStatus))");

  let response: Response;
  try {
    response = await fetchGoogle(url, token);
  } catch {
    return { status: "error", message: "連不上 Google,請稍後再試" };
  }
  if (response.status === 401) {
    store.delete(GOOGLE_CALENDAR_TOKEN_COOKIE);
    return { status: "needsAuth" };
  }
  if (response.status === 403) {
    // 403 有好幾種原因(專案沒啟用 Calendar API、授權沒勾到日曆權限、額度),看 Google 回的內容分辨,不要一句話帶過。
    const why = explainGoogleForbidden(await response.json().catch(() => null));
    if (why.reauthorize) store.delete(GOOGLE_CALENDAR_TOKEN_COOKIE);
    return { status: "error", message: why.message, reauthorize: why.reauthorize };
  }
  if (!response.ok) return { status: "error", message: `讀取 Google 日曆失敗(HTTP ${response.status})` };

  const body = (await response.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
  const candidates = toCandidates(body.items ?? []);

  // 匯入過的可能是「會議與其他」,也可能掛到工作項(那是工作項工時),兩張表都要看。
  const imported = {
    where: { userId: session.userId, externalId: { in: candidates.map((c) => c.externalId) } },
    select: { id: true, externalId: true, date: true, startMinute: true, hours: true },
  };
  const [activity, project] = await Promise.all([
    prisma.activityTimeEntry.findMany(imported),
    prisma.timeEntry.findMany(imported),
  ]);
  const byExternalId = new Map([...activity, ...project].map((e) => [e.externalId!, e]));

  return {
    status: "ok",
    truncated: !!body.nextPageToken,
    rows: candidates.map((c) => {
      const entry = byExternalId.get(c.externalId);
      if (!entry) return { ...c, state: "new", entryId: null };
      const same = entry.date === c.date && entry.startMinute === c.startMinute && Number(entry.hours) === c.hours;
      return { ...c, state: same ? "imported" : "changed", entryId: entry.id };
    }),
  };
}

export type CalendarImportItem = {
  externalId: string;
  title: string;
  date: string;
  startMinute: number;
  hours: number;
  /** 新增時用的類別與對應專案;更新已匯入的只改時間,這幾個不看。 */
  categoryId: string;
  boardId: string | null;
  /** 掛到對應專案底下的風險 / 議題,或工作項(兩個最多一個)。掛到工作項的記成那個工作項的工時。 */
  riskEntryId?: string | null;
  itemId?: string | null;
};

export type CalendarTargets = {
  risks: { id: string; title: string; tag: string; closed: boolean }[];
  /** path 是「群組 / 上層工作項 / 名稱」。 */
  items: { id: string; path: string }[];
};

/** 匯入時選了對應專案後,可以掛到哪些風險 / 議題與工作項。 */
export async function listCalendarTargets(boardId: string): Promise<CalendarTargets> {
  const session = await requireSession();
  const board = await prisma.board.findFirst({
    where: { id: boardId, ...accessibleBoardWhere(session) },
    select: { id: true },
  });
  if (!board) return { risks: [], items: [] };

  const [risks, items] = await Promise.all([
    prisma.riskEntry.findMany({
      where: { boardId },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, status: true, kind: true, mantisId: true },
    }),
    prisma.item.findMany({
      where: { boardId, deletedAt: null },
      orderBy: [{ group: { order: "asc" } }, { order: "asc" }],
      select: { id: true, name: true, parentId: true, group: { select: { name: true } } },
    }),
  ]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const names = (item: (typeof items)[number]): string[] => {
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    return parent ? [...names(parent), item.name] : [item.group.name, item.name];
  };
  return {
    risks: risks
      .map((r) => ({ id: r.id, title: r.title, tag: riskLinkTag(r), closed: r.status === "CLOSED" || r.status === "NAI" }))
      .sort((a, b) => Number(a.closed) - Number(b.closed)),
    items: items.map((i) => ({ id: i.id, path: names(i).join(" / ") })),
  };
}

export type CalendarImportResult = { created: number; updated: number; failed: string[] };

/**
 * 把勾選的行程匯入成工時:預設是「會議與其他」(可連風險 / 議題),掛到工作項的記成工作項工時。
 *
 * 新的走一般登記(對應專案的要核准、免審核的人直接生效、一天 24 小時上限);已經匯入過的
 * 只更新日期、開始時間與時數,類別、對應專案、備註保留使用者自己改的。
 */
export async function importGoogleCalendarEvents(items: CalendarImportItem[]): Promise<CalendarImportResult | { error: string }> {
  const session = await requireSession();
  if (items.length === 0) return { error: "請至少勾選一個行程" };
  if (items.length > MAX_EVENTS) return { error: `一次最多匯入 ${MAX_EVENTS} 個行程` };

  const result: CalendarImportResult = { created: 0, updated: 0, failed: [] };
  for (const item of items) {
    const label = `${item.date} ${item.title}`;
    if (!isValidExternalId(item.externalId)) {
      result.failed.push(`${label}:行程識別不正確`);
      continue;
    }
    if (!isValidIsoDate(item.date) || !Number.isFinite(item.hours) || item.hours <= 0) {
      result.failed.push(`${label}:日期或時數不正確`);
      continue;
    }
    const startError = validateStartMinute(item.startMinute, item.hours);
    if (startError) {
      result.failed.push(`${label}:${startError}`);
      continue;
    }

    const where = { userId: session.userId, externalId: item.externalId };
    const activity = await prisma.activityTimeEntry.findFirst({
      where,
      select: { id: true, categoryId: true, boardId: true, riskEntryId: true, note: true },
    });
    const project = activity
      ? null
      : await prisma.timeEntry.findFirst({ where, select: { id: true, itemId: true, note: true } });
    try {
      const time = { date: item.date, hours: item.hours, startMinute: item.startMinute };
      let outcome: { error?: string };
      if (activity) {
        outcome = await updateActivityTime(activity.id, {
          ...time,
          categoryId: activity.categoryId,
          boardId: activity.boardId,
          riskEntryId: activity.riskEntryId,
          note: activity.note ?? "",
        });
      } else if (project) {
        outcome = await updateTimeEntry(project.id, { ...time, itemId: project.itemId, note: project.note ?? "" });
      } else if (item.itemId) {
        const target = await prisma.item.findFirst({
          where: { id: item.itemId, boardId: item.boardId ?? "", deletedAt: null },
          select: { id: true },
        });
        outcome = target
          ? await logTime(
              target.id,
              item.date,
              item.hours,
              item.title.slice(0, 200),
              undefined,
              item.startMinute,
              null,
              null,
              item.externalId
            )
          : { error: "找不到這個工作項,或它不在選的專案裡" };
      } else {
        outcome = await logActivityTime({
          ...time,
          categoryId: item.categoryId,
          boardId: item.boardId || null,
          riskEntryId: item.riskEntryId || null,
          note: item.title.slice(0, 200),
          externalId: item.externalId,
        });
      }
      if (outcome.error) result.failed.push(`${label}:${outcome.error}`);
      else if (activity || project) result.updated++;
      else result.created++;
    } catch (err) {
      result.failed.push(`${label}:${err instanceof Error ? err.message : "匯入失敗"}`);
    }
  }
  return result;
}
