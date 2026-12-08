import { describe, expect, it } from "vitest";
import { internalRefUrl, MAX_LINKS_PER_MESSAGE, normalizeChatLink, normalizeChatLinks, normalizeRefTab, REF_ITEM_TABS, refLinkLabel } from "./chatLinks";

describe("normalizeChatLink", () => {
  it("收 http / https 的網址,沒取名字就用網域加路徑", () => {
    expect(normalizeChatLink({ url: "https://example.com/doc/spec" })).toEqual({
      link: { url: "https://example.com/doc/spec", label: "example.com/doc/spec" },
    });
    expect(normalizeChatLink({ url: "http://example.com" })).toMatchObject({ link: { label: "example.com" } });
  });

  it("沒寫通訊協定的補 https://", () => {
    expect(normalizeChatLink({ url: "example.com/a" })).toMatchObject({ link: { url: "https://example.com/a" } });
  });

  it("取了名字就用名字(空白壓成一個、過長截短)", () => {
    expect(normalizeChatLink({ url: "https://e.com", label: "  設計   文件 " })).toMatchObject({ link: { label: "設計 文件" } });
    const long = normalizeChatLink({ url: "https://e.com", label: "字".repeat(200) });
    expect("link" in long && long.link.label.length).toBe(80);
  });

  it("擋掉會執行東西或不是網頁的協定", () => {
    for (const url of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,<script>1</script>", "ftp://example.com/x", "file:///etc/passwd", "vbscript:x"]) {
      expect(normalizeChatLink({ url })).toHaveProperty("error");
    }
  });

  it("本系統看板底下的路徑可以(給引用工作項 / 風險 / 議題用),其他路徑不行", () => {
    expect(normalizeChatLink({ url: "/boards/abc123?highlight=item1", label: "工作項:外殼" })).toEqual({
      link: { url: "/boards/abc123?highlight=item1", label: "工作項:外殼" },
    });
    expect(normalizeChatLink({ url: "/boards/abc123?view=risks" })).toMatchObject({ link: { label: "本系統連結" } });
    for (const url of ["/api/users", "//evil.com/x", "/boards/../admin", "/boards/abc?x=<script>"]) {
      expect(normalizeChatLink({ url })).toHaveProperty("error");
    }
  });

  it("空的、格式不對的", () => {
    expect(normalizeChatLink({ url: "  " })).toEqual({ error: "請輸入連結的網址" });
    expect(normalizeChatLink({ url: "not a url" })).toHaveProperty("error");
    expect(normalizeChatLink({ url: "https://nodot" })).toHaveProperty("error");
  });
});

describe("normalizeChatLinks", () => {
  it("一則訊息最多 10 個", () => {
    const many = Array.from({ length: MAX_LINKS_PER_MESSAGE + 1 }, (_, i) => ({ url: `https://e.com/${i}` }));
    expect(normalizeChatLinks(many)).toHaveProperty("error");
    expect(normalizeChatLinks(many.slice(0, MAX_LINKS_PER_MESSAGE))).toHaveProperty("links");
  });

  it("有一個不合格就整批回錯誤", () => {
    expect(normalizeChatLinks([{ url: "https://e.com" }, { url: "javascript:1" }])).toHaveProperty("error");
  });
});

describe("internalRefUrl", () => {
  it("工作項指到那一列,風險、議題指到風險登記冊", () => {
    // 兩筆不同的風險要是不同的網址,同一則訊息才能都引用
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1" })).not.toBe(internalRefUrl({ kind: "risk", boardId: "b1", id: "r2" }));
    expect(internalRefUrl({ kind: "item", boardId: "b1", id: "i1" })).toBe("/boards/b1?highlight=i1");
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1" })).toBe("/boards/b1?view=risks&risk=r1");
    expect(internalRefUrl({ kind: "issue", boardId: "b1", id: "r2" })).toBe("/boards/b1?view=risks&risk=r2");
  });

  it("產生的位置一定通得過 normalizeChatLink", () => {
    const url = internalRefUrl({ kind: "item", boardId: "cmvq6ne6j0001ro2zrmgnhqxl", id: "cmuz354j5000dp224dp2kmdix" });
    expect(normalizeChatLink({ url })).toHaveProperty("link");
    const riskUrl = internalRefUrl({ kind: "issue", boardId: "cmvq6ne6j0001ro2zrmgnhqxl", id: "cmuz354j5000dp224dp2kmdix" });
    expect(normalizeChatLink({ url: riskUrl })).toHaveProperty("link");
  });
});

describe("引用工作項時指定項目視窗的分頁", () => {
  const base = { kind: "item" as const, boardId: "b1", id: "i1" };

  it("沒指定、或指定預設的「更新」:網址跟以前一樣,不帶分頁", () => {
    expect(internalRefUrl(base)).toBe("/boards/b1?highlight=i1");
    expect(internalRefUrl({ ...base, tab: "updates" })).toBe("/boards/b1?highlight=i1");
    expect(internalRefUrl({ ...base, tab: null })).toBe("/boards/b1?highlight=i1");
  });

  it("指定其他分頁:帶 highlightTab,而且過得了內部路徑檢查", () => {
    for (const tab of ["files", "links", "activity", "card", "checklist", "cost"]) {
      const url = internalRefUrl({ ...base, tab });
      expect(url).toBe(`/boards/b1?highlight=i1&highlightTab=${tab}`);
      expect(normalizeChatLink({ url })).toMatchObject({ link: { url } });
    }
  });

  it("不認得的分頁當沒指定;風險、議題沒有分頁", () => {
    expect(internalRefUrl({ ...base, tab: "nope" })).toBe("/boards/b1?highlight=i1");
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1", tab: "checklist" })).toBe("/boards/b1?view=risks&risk=r1");
  });

  it("同一個項目的不同分頁是不同的連結(同一則訊息可以各引用一次)", () => {
    const a = internalRefUrl({ ...base, tab: "checklist" });
    const b = internalRefUrl({ ...base, tab: "activity" });
    expect(a).not.toBe(b);
    expect(normalizeChatLinks([{ url: a }, { url: b }])).toMatchObject({ links: [{ url: a }, { url: b }] });
  });

  it("連結標籤:指定分頁寫成「工作項(待辦事項):名稱」;預設與風險不加", () => {
    expect(refLinkLabel("工作項", "樣機組裝", "item", "checklist")).toBe("工作項(待辦事項):樣機組裝");
    expect(refLinkLabel("工作項", "樣機組裝", "item", "cost")).toBe("工作項(工時與費用):樣機組裝");
    expect(refLinkLabel("工作項", "樣機組裝", "item", "updates")).toBe("工作項:樣機組裝");
    expect(refLinkLabel("工作項", "樣機組裝", "item")).toBe("工作項:樣機組裝");
    expect(refLinkLabel("風險", "模具延誤", "risk", "checklist")).toBe("風險:模具延誤");
  });

  it("風險、議題、問題:指定分頁就帶 riskTab,預設(內容與審核)與不認得的不帶", () => {
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1", tab: "todos" })).toBe("/boards/b1?view=risks&risk=r1&riskTab=todos");
    expect(internalRefUrl({ kind: "issue", boardId: "b1", id: "r2", tab: "updates" })).toBe("/boards/b1?view=risks&risk=r2&riskTab=updates");
    expect(internalRefUrl({ kind: "mantis", boardId: "b1", id: "r3", tab: "history" })).toBe("/boards/b1?view=risks&risk=r3&riskTab=history");
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1", tab: "content" })).toBe("/boards/b1?view=risks&risk=r1");
    expect(internalRefUrl({ kind: "risk", boardId: "b1", id: "r1", tab: "nope" })).toBe("/boards/b1?view=risks&risk=r1");
    expect(normalizeChatLink({ url: internalRefUrl({ kind: "risk", boardId: "b1", id: "r1", tab: "todos" }) })).toMatchObject({ link: { url: "/boards/b1?view=risks&risk=r1&riskTab=todos" } });
    expect(refLinkLabel("風險", "模具延誤", "risk", "todos")).toBe("風險(待辦事項):模具延誤");
    expect(refLinkLabel("議題", "良率偏低", "issue", "content")).toBe("議題:良率偏低");
  });

  it("七個分頁的名稱與順序跟項目視窗一致", () => {
    expect(REF_ITEM_TABS.map((t) => t.label)).toEqual(["更新", "檔案", "連結", "活動紀錄", "項目卡片", "待辦事項", "工時與費用"]);
    expect(normalizeRefTab("checklist")).toBe("checklist");
    expect(normalizeRefTab("updates")).toBeNull();
  });
});
