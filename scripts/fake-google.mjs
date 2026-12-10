/**
 * 假的 Google——在自己的電腦上把「Google 日曆授權 → 轉回 → 讀行程」整條流程在瀏覽器裡走一遍(不碰真的 Google)。
 *
 * 用法:
 *   1. node scripts/fake-google.mjs                      (監聽 4010)
 *   2. 啟動系統(next start -p 3100)時帶:
 *        APP_BASE_URL=http://localhost:3100 GOOGLE_CLIENT_ID=fake GOOGLE_CLIENT_SECRET=fake
 *        GOOGLE_AUTH_URL=http://localhost:4010/auth GOOGLE_TOKEN_URL=http://localhost:4010/token
 *        GOOGLE_CALENDAR_API_BASE=http://localhost:4010
 *   3. 登入後到「工時」,按「Google 日曆」→「連結 Google 日曆」,會直接轉回、讀到兩個行程。
 *   想測「第一次連不上」:啟動時加環境變數 FAKE_GOOGLE_FAIL_FIRST=1,日曆 API 第一次呼叫會斷線。
 * 純邏輯的版本(含第一次連不上會自動重試)在 src/lib/actions/googleCalendar.test.ts。
 */
import http from "node:http";
import { URL } from "node:url";

const port = Number(process.env.FAKE_GOOGLE_PORT || 4010);
let calendarCalls = 0;
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);

http
  .createServer((req, res) => {
    const u = new URL(req.url, `http://localhost:${port}`);
    log(req.method, u.pathname);
    if (u.pathname === "/auth") {
      // 模擬使用者選好帳號、按同意之後,Google 轉回 redirect_uri。
      const back = new URL(u.searchParams.get("redirect_uri"));
      back.searchParams.set("code", "fake-code");
      back.searchParams.set("state", u.searchParams.get("state"));
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (u.pathname === "/token") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ access_token: "fake-access-token", expires_in: 3599, token_type: "Bearer" }));
    }
    if (u.pathname === "/calendar/v3/calendars/primary/events") {
      calendarCalls++;
      if (process.env.FAKE_GOOGLE_FAIL_FIRST && calendarCalls === 1) return req.socket.destroy();
      const min = new Date(u.searchParams.get("timeMin"));
      const day = new Date(min.getTime() + 86400000 * 1.5);
      const iso = (d, h) => {
        const x = new Date(d);
        x.setUTCHours(h, 0, 0, 0);
        return x.toISOString();
      };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          items: [
            { id: "evt1", summary: "週會", status: "confirmed", start: { dateTime: iso(day, 2) }, end: { dateTime: iso(day, 3) } },
            { id: "evt2", summary: "設計審查", status: "confirmed", start: { dateTime: iso(day, 6) }, end: { dateTime: iso(day, 8) } },
          ],
        })
      );
    }
    res.writeHead(404);
    res.end();
  })
  .listen(port, () => log(`fake google on ${port}`));
