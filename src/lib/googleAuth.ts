export const GOOGLE_TOKEN_COOKIE = "google_sheets_token";
export const GOOGLE_STATE_COOKIE = "google_oauth_state";
export const GOOGLE_RETURN_TO_COOKIE = "google_oauth_return_to";
export const GOOGLE_SHEETS_SCOPE =
  "https://www.googleapis.com/auth/spreadsheets.readonly";

/** 讀日曆行程用:只讀行程(標題、時間),不含日曆設定。 */
export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
export const GOOGLE_CALENDAR_TOKEN_COOKIE = "google_calendar_token";
/** 授權流程共用同一個 state cookie 與回呼網址,靠 state 的前綴分辨是日曆還是 Google Sheet。 */
export const GOOGLE_CALENDAR_STATE_PREFIX = "cal:";
/** 日曆授權暫存在瀏覽器多久(Google 的 token 本來就一小時)。 */
export const GOOGLE_CALENDAR_TOKEN_MAX_AGE_SECONDS = 3600;

/**
 * Google 的授權頁與換 token 的網址。正式環境用 Google 的;測試用假的 Google 時(整條授權流程在瀏覽器裡走一遍)
 * 可以用 GOOGLE_AUTH_URL、GOOGLE_TOKEN_URL 換掉(日曆 API 的位址是 GOOGLE_CALENDAR_API_BASE)。
 */
export const googleAuthUrl = () => process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
export const googleTokenUrl = () => process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";

export function googleRedirectUri(): string {
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  return `${baseUrl}/api/auth/google/callback`;
}

/** Only allow redirecting back to a same-app relative path, never an
 *  external URL — a bare "/x" is safe, "//x" or "https://x" are not. */
export function isSafeReturnPath(path: string | null | undefined): path is string {
  return !!path && path.startsWith("/") && !path.startsWith("//");
}
