import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { allExpenseHelpAnchors, allHelpAnchors, allIssueHelpAnchors, allMaterialsHelpAnchors, ELEMENT_TOPICS, helpTopicFor, helpTopicForElement, manualHref, MODAL_HELP, systemBaseOf } from "./helpTopics";
import { parseManual } from "./manual";

describe("helpTopicFor", () => {
  it("maps the main pages to their chapters", () => {
    expect(helpTopicFor("/dashboard", null, false)).toMatchObject({ label: "儀表板", anchor: "ch-16" });
    expect(helpTopicFor("/dashboard/project/abc", null, false)).toMatchObject({ label: "專案儀表板", anchor: "s-16-1" });
    expect(helpTopicFor("/reports/weekly", null, false).anchor).toBe("ch-19");
    expect(helpTopicFor("/timesheet", null, false).anchor).toBe("ch-17");
    expect(helpTopicFor("/approvals", null, false).anchor).toBe("ch-18");
    expect(helpTopicFor("/chat", null, false).anchor).toBe("s-1-7");
    expect(helpTopicFor("/updates", null, false).anchor).toBe("s-1-6");
    expect(helpTopicFor("/search", null, false).anchor).toBe("s-20-1");
  });

  it("ISSUE TRACKER 各頁對到 ISSUE TRACKER 自己的手冊,案件頁(/issues/<id>)與列表分開", () => {
    expect(helpTopicFor("/issues", null, false)).toMatchObject({ label: "ISSUE TRACKER:案件列表", anchor: "ch-7" });
    expect(helpTopicFor("/issues?mine=1", null, false).anchor).toBe("ch-7");
    expect(helpTopicFor("/issues/new", null, false).anchor).toBe("ch-2");
    expect(helpTopicFor("/issues/new/quick", null, false).anchor).toBe("s-2-1");
    expect(helpTopicFor("/issues/stats", null, false).anchor).toBe("ch-7");
    expect(helpTopicFor("/issues/admin", null, false).anchor).toBe("ch-9");
    expect(helpTopicFor("/issues/approvals", null, false).anchor).toBe("s-4-3");
    expect(helpTopicFor("/issues/cmwk57lo7002klg2l53hbt0aa", null, false)).toMatchObject({ label: "ISSUE TRACKER:案件頁", anchor: "ch-3" });
    // ISSUE TRACKER 裡共用的頁面:說明也寫在 ISSUE TRACKER 自己的手冊(不是專案管理系統的章節)
    expect(helpTopicFor("/issues/timesheet", null, false).anchor).toBe("ch-12");
    expect(helpTopicFor("/issues/org-chart", null, true).anchor).toBe("s-11-2");
    expect(helpTopicFor("/issues/users", null, true).anchor).toBe("s-11-1");
    expect(helpTopicFor("/issues/users", null, false).anchor).toBe("s-11-1");
    expect(helpTopicFor("/issues/feedback", null, true).anchor).toBe("ch-13");
    expect(helpTopicFor("/issues/manual", null, false).anchor).toBe("");
    expect(helpTopicFor("/issues/settings", null, false).anchor).toBe("s-10-1");
    expect(helpTopicForElement((sel) => sel.includes("[data-issue-mantis]"), false, "/issues")).toMatchObject({ anchor: "ch-8" });
    expect(helpTopicForElement((sel) => sel.includes("[data-issue-approval]"), false, "/issues")).toMatchObject({ anchor: "s-4-3" });
    expect(helpTopicForElement((sel) => sel.includes("[data-issue-flow]"), false, "/issues")).toMatchObject({ anchor: "s-4-1" });
    // 共用頁面上的元素:在 ISSUE TRACKER 裡查 ISSUE TRACKER 的手冊,在專案管理系統裡查專案管理系統的手冊
    expect(helpTopicForElement((sel) => sel.includes("[data-org-node]"), false, "/issues")).toMatchObject({ anchor: "s-11-2" });
    expect(helpTopicForElement((sel) => sel.includes("[data-org-node]"), false)).toMatchObject({ anchor: "s-21-1b" });
  });
  it("使用導覽頁對到手冊的畫面總覽,使用手冊頁本身回手冊首頁", () => {
    expect(helpTopicFor("/manual/tour", null, false)).toMatchObject({ label: "使用導覽", anchor: "s-1-2" });
    expect(helpTopicFor("/manual", null, false).anchor).toBe("");
  });
  it("ISSUE TRACKER 的元素標記只在 ISSUE TRACKER 查得到", () => {
    expect(helpTopicForElement((sel) => sel.includes("[data-issue-flow]"), false)).toBeNull();
  });

  it("手冊連結跟著系統走:ISSUE TRACKER 的頁面開 /issues/manual,其他開 /manual", () => {
    expect(systemBaseOf("/issues")).toBe("/issues");
    expect(systemBaseOf("/issues/stats")).toBe("/issues");
    expect(systemBaseOf("/issues/users")).toBe("/issues");
    expect(systemBaseOf("/issuesx")).toBe("");
    expect(systemBaseOf("/boards/b1")).toBe("");
    expect(manualHref("s-4-3", "/issues")).toBe("/issues/manual#s-4-3");
    expect(manualHref("", "/issues")).toBe("/issues/manual");
    expect(manualHref("ch-9")).toBe("/manual#ch-9");
  });

  it("a board is on its table view until the page says otherwise, and follows the tab it registers", () => {
    expect(helpTopicFor("/boards/b1", null, false).anchor).toBe("ch-4");
    expect(helpTopicFor("/boards/b1", "board:table", false).anchor).toBe("ch-4");
    expect(helpTopicFor("/boards/b1", "board:gantt", false)).toMatchObject({ label: "甘特圖", anchor: "ch-9" });
    expect(helpTopicFor("/boards/b1", "board:kanban", false).anchor).toBe("ch-8");
    expect(helpTopicFor("/boards/b1", "board:risks", false).anchor).toBe("ch-11");
    expect(helpTopicFor("/boards/b1", "board:issues", false).anchor).toBe("s-11-5");
    expect(helpTopicFor("/boards/b1", "board:budget", false).anchor).toBe("ch-14");
    expect(helpTopicFor("/boards/b1", "board:gates", false).anchor).toBe("ch-12");
    expect(helpTopicFor("/boards/b1", "board:changes", false).anchor).toBe("ch-13");
    expect(helpTopicFor("/boards/b1", "board:report", false).anchor).toBe("ch-10");
  });

  it("an unknown board tab falls back to the table chapter instead of nothing", () => {
    expect(helpTopicFor("/boards/b1", "board:something-new", false).anchor).toBe("ch-4");
  });

  it("the windows that block the page underneath carry their own help topic", () => {
    expect(MODAL_HELP.itemCard).toEqual({ label: "項目卡片", anchor: "ch-5" });
    expect(MODAL_HELP.assignment).toEqual({ label: "點長條:人員分配視窗", anchor: "s-9-6" });
  });

  it("a hint that is not a board tab is ignored", () => {
    expect(helpTopicFor("/boards/b1", "item-card", false).anchor).toBe("ch-4");
    expect(helpTopicFor("/dashboard", "board:gantt", false).anchor).toBe("ch-16");
  });

  it("admin chapters are only linked for admins; everyone else lands on the manual's front page", () => {
    expect(helpTopicFor("/settings", null, true)).toMatchObject({ label: "系統設定", anchor: "s-21-3" });
    expect(helpTopicFor("/settings", null, false)).toEqual({ label: "系統設定", anchor: "" });
    expect(helpTopicFor("/org-chart", null, false).anchor).toBe("");
    expect(helpTopicFor("/org-chart", null, true).anchor).toBe("s-21-1b");
    expect(helpTopicFor("/audit", null, true).anchor).toBe("s-21-2");
    expect(helpTopicFor("/feedback", null, true).anchor).toBe("s-21-2b");
  });

  it("a longer prefix beats a shorter one, and a prefix only matches whole path segments", () => {
    expect(helpTopicFor("/dashboard/project/x", null, false).label).toBe("專案儀表板");
    expect(helpTopicFor("/boardsomething", null, false).label).toBe("快速開始");
  });

  it("ignores the query string and a trailing slash", () => {
    expect(helpTopicFor("/reports/weekly?x=1", null, false).anchor).toBe("ch-19");
    expect(helpTopicFor("/timesheet/", null, false).anchor).toBe("ch-17");
  });

  it("unknown pages open the quick-start chapter", () => {
    expect(helpTopicFor("/something-new", null, false)).toMatchObject({ label: "快速開始", anchor: "ch-1" });
    expect(helpTopicFor("/", null, false).anchor).toBe("ch-1");
  });

  it("the manual page itself opens the manual front page", () => {
    expect(helpTopicFor("/manual", null, false).anchor).toBe("");
  });
});

describe("helpTopicForElement", () => {
  /** 假裝選到的元素(或它的上層)帶著這些 data 標記。 */
  const has = (...marks: string[]) => (selector: string) => selector.split(",").some((part) => marks.includes(part.trim()));

  it("finds the chapter for the spot that was picked", () => {
    expect(helpTopicForElement(has("[data-gantt-bar]"), false)).toMatchObject({ anchor: "s-9-3" });
    expect(helpTopicForElement(has("[data-todo-deadline-row]"), false)).toMatchObject({ label: "儀表板:待辦事項期限", anchor: "ch-16" });
    expect(helpTopicForElement(has("[data-risk-todo]"), false)).toMatchObject({ anchor: "s-11-3b" });
    expect(helpTopicForElement(has("[data-member-row]"), false)).toMatchObject({ anchor: "ch-2" });
  });

  it("the more specific spot wins when several match (a bar inside a gantt row)", () => {
    expect(helpTopicForElement(has("[data-gantt-row]", "[data-gantt-bar]"), false)?.anchor).toBe("s-9-3");
  });

  it("is null when nothing known was picked, so the caller falls back to the whole screen", () => {
    expect(helpTopicForElement(has(), false)).toBeNull();
  });

  it("admin-only spots send everyone else to the manual front page", () => {
    expect(helpTopicForElement(has("[data-feedback-row]"), true)).toMatchObject({ anchor: "s-21-2b" });
    expect(helpTopicForElement(has("[data-feedback-row]"), false)).toEqual({ label: "使用者回報", anchor: "" });
  });

  it("every entry is a valid selector list with a topic", () => {
    for (const [selector, topic] of ELEMENT_TOPICS) {
      expect(selector.split(",").every((part) => /^\[data-[a-z0-9-]+\]$/.test(part.trim()))).toBe(true);
      expect(topic.label.length).toBeGreaterThan(0);
    }
  });
});

describe("manualHref", () => {
  it("jumps to the anchor, or to the front page when there is none", () => {
    expect(manualHref("ch-9")).toBe("/manual#ch-9");
    expect(manualHref("s-9-6")).toBe("/manual#s-9-6");
    expect(manualHref("")).toBe("/manual");
  });
});

describe("every anchor the help button can open exists in the real manual", () => {
  const manual = parseManual(readFileSync(path.join(process.cwd(), "docs", "使用手冊.md"), "utf8"));
  const ids = new Set(manual.chapters.flatMap((c) => [c.id, ...c.sections.map((s) => s.id)]));

  it("has every chapter and section the table points at", () => {
    const missing = allHelpAnchors().filter((a) => !ids.has(a));
    expect(missing).toEqual([]);
  });

  it("the admin-only sections are inside the admin-only chapter (so members are sent to the front page instead)", () => {
    const adminChapter = manual.chapters.find((c) => c.id === "ch-21");
    expect(adminChapter?.adminOnly).toBe(true);
    for (const anchor of ["s-21-1", "s-21-1b", "s-21-2", "s-21-2b", "s-21-3"]) {
      expect(adminChapter?.sections.map((s) => s.id)).toContain(anchor);
    }
  });
});

describe("物料採購系統的說明對到它自己的手冊", () => {
  it("各頁對到對應章節;單號詳細頁與草稿修改頁另外處理", () => {
    expect(helpTopicFor("/materials", null, false)).toMatchObject({ label: "物料採購:備料申請", anchor: "ch-2" });
    expect(helpTopicFor("/materials?scope=board", null, false).anchor).toBe("ch-2");
    expect(helpTopicFor("/materials/new", null, false).anchor).toBe("s-2-1");
    expect(helpTopicFor("/materials/queue", null, false).anchor).toBe("ch-4");
    expect(helpTopicFor("/materials/parts", null, false).anchor).toBe("ch-5");
    expect(helpTopicFor("/materials/parts/import", null, false).anchor).toBe("s-5-2");
    expect(helpTopicFor("/materials/vendors", null, false).anchor).toBe("ch-6");
    expect(helpTopicFor("/materials/manual", null, false).anchor).toBe("");
    expect(helpTopicFor("/materials/cmxy9jo6m0001169g3t8ccbf7", null, false)).toMatchObject({ label: "物料採購:備料申請詳細", anchor: "s-2-3" });
    expect(helpTopicFor("/materials/cmxy9jo6m0001169g3t8ccbf7/edit", null, false).anchor).toBe("s-2-1");
  });
  it("手冊連結留在物料採購系統裡;/materialsx 不算", () => {
    expect(systemBaseOf("/materials")).toBe("/materials");
    expect(systemBaseOf("/materials/queue")).toBe("/materials");
    expect(systemBaseOf("/materialsx")).toBe("");
    expect(manualHref("ch-4", "/materials")).toBe("/materials/manual#ch-4");
    expect(manualHref("", "/materials")).toBe("/materials/manual");
  });
  it("選取元素:物料採購系統沒有登記元素對應,退回整個畫面", () => {
    expect(helpTopicForElement(() => true, true, "/materials")).toBeNull();
  });
});

describe("費用申請系統的「?」開它自己的手冊", () => {
  it("各畫面對到章節;/expense/<單> 是申請單頁", () => {
    expect(helpTopicFor("/expense", null, false)).toMatchObject({ label: "費用申請:我的申請", anchor: "s-2-5" });
    expect(helpTopicFor("/expense/new?nreLineId=abc", null, false).anchor).toBe("ch-2");
    expect(helpTopicFor("/expense/approvals", null, false).anchor).toBe("ch-3");
    expect(helpTopicFor("/expense/cmxy9jo6m0001169g3t8ccbf7", null, false)).toMatchObject({ label: "費用申請:申請單", anchor: "ch-4" });
    expect(helpTopicFor("/expense/cmxy9jo6m0001169g3t8ccbf7/edit", null, false).anchor).toBe("s-2-5");
    expect(helpTopicFor("/expense/budget/new", null, false).anchor).toBe("ch-6");
    expect(helpTopicFor("/expense/manual", null, false).anchor).toBe("");
  });

  it("手冊連結留在費用申請系統裡;/expensex 不算;選取元素退回整個畫面", () => {
    expect(systemBaseOf("/expense/new")).toBe("/expense");
    expect(systemBaseOf("/expensex")).toBe("");
    expect(manualHref("ch-3", "/expense")).toBe("/expense/manual#ch-3");
    expect(helpTopicForElement(() => true, true, "/expense")).toBeNull();
  });

  const manual = parseManual(readFileSync(path.join(process.cwd(), "docs", "費用申請系統使用手冊.md"), "utf8"));
  const ids = new Set(manual.chapters.flatMap((c) => [c.id, ...c.sections.map((s) => s.id)]));

  it("對到的錨點都在手冊裡", () => {
    expect(allExpenseHelpAnchors().filter((a) => !ids.has(a))).toEqual([]);
  });
});

describe("every anchor the materials help button can open exists in the materials manual", () => {
  const manual = parseManual(readFileSync(path.join(process.cwd(), "docs", "物料採購系統使用手冊.md"), "utf8"));
  const ids = new Set(manual.chapters.flatMap((c) => [c.id, ...c.sections.map((s) => s.id)]));

  it("has every chapter and section the table points at", () => {
    expect(allMaterialsHelpAnchors().filter((a) => !ids.has(a))).toEqual([]);
  });

  it("has a version line and no admin-only chapter (roles are marked inline)", () => {
    expect(manual.version).toBe("2026-12-22");
    expect(manual.chapters.some((c) => c.adminOnly)).toBe(false);
    expect(manual.chapters.length).toBe(10);
  });
});

describe("every anchor the ISSUE TRACKER help button can open exists in the ISSUE TRACKER manual", () => {
  const manual = parseManual(readFileSync(path.join(process.cwd(), "docs", "ISSUE-TRACKER使用手冊.md"), "utf8"));
  const ids = new Set(manual.chapters.flatMap((c) => [c.id, ...c.sections.map((s) => s.id)]));

  it("has every chapter and section the table points at", () => {
    expect(allIssueHelpAnchors().filter((a) => !ids.has(a))).toEqual([]);
  });

  it("has no admin-only chapter (the ISSUE TRACKER manager is not the system admin, so the manual marks roles inline)", () => {
    expect(manual.chapters.some((c) => c.adminOnly)).toBe(false);
  });
});
