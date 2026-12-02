import { describe, expect, it } from "vitest";
import { findMentionedUserIds, splitMentions, activeMentionQuery, activeTrigger, splitRefs } from "./mentions";

const users = [
  { id: "u1", name: "Stanley Huang" },
  { id: "u2", name: "Alex" },
  { id: "u3", name: "Alex Chen" },
  { id: "u4", name: "青雲_PM_ALEX" },
];

describe("findMentionedUserIds", () => {
  it("matches a name with a space in it, not just the first word", () => {
    expect(findMentionedUserIds("@Stanley Huang 麻煩看一下", users)).toEqual(["u1"]);
  });

  it("prefers the longer name when one is a prefix of another", () => {
    expect(findMentionedUserIds("@Alex Chen 請確認", users)).toEqual(["u3"]);
    expect(findMentionedUserIds("@Alex 請確認", users)).toEqual(["u2"]);
  });

  it("handles a non-latin name", () => {
    expect(findMentionedUserIds("@青雲_PM_ALEX 這個排程", users)).toEqual(["u4"]);
  });

  it("returns each person once however many times they appear", () => {
    expect(findMentionedUserIds("@Alex 跟 @Alex 都要", users)).toEqual(["u2"]);
  });

  it("finds several people in one comment", () => {
    expect(findMentionedUserIds("@Alex 和 @Stanley Huang 討論", users).sort()).toEqual(["u1", "u2"]);
  });

  it("ignores an @ that is not a known name", () => {
    expect(findMentionedUserIds("寄到 me@example.com 就好", users)).toEqual([]);
    expect(findMentionedUserIds("@Nobody 在嗎", users)).toEqual([]);
  });
});

describe("splitMentions", () => {
  it("separates the mention runs from the surrounding text", () => {
    expect(splitMentions("嗨 @Alex 請看", users)).toEqual([
      { kind: "text", text: "嗨 " },
      { kind: "mention", text: "@Alex", userId: "u2" },
      { kind: "text", text: " 請看" },
    ]);
  });

  it("leaves a body with no mentions as one run of text", () => {
    expect(splitMentions("沒有提及任何人", users)).toEqual([{ kind: "text", text: "沒有提及任何人" }]);
  });

  it("keeps a stray @ as plain text", () => {
    expect(splitMentions("a@b", users)).toEqual([{ kind: "text", text: "a@b" }]);
  });
});

describe("activeMentionQuery", () => {
  it("reports what has been typed since the @", () => {
    // "嗨"=0, " "=1, "@"=2, so the mention starts at index 2.
    expect(activeMentionQuery("嗨 @Sta", 6)).toEqual({ query: "Sta", at: 2 });
  });

  it("keeps going past a space, since names contain them", () => {
    expect(activeMentionQuery("@Stanley Hu", 11)?.query).toBe("Stanley Hu");
  });

  it("is null when the caret is not after an @", () => {
    expect(activeMentionQuery("沒有提及", 4)).toBeNull();
  });

  it("is null for an @ inside a word, so an email address does not open the picker", () => {
    expect(activeMentionQuery("me@example", 10)).toBeNull();
  });

  it("gives up at a newline or a long run", () => {
    expect(activeMentionQuery("@Alex\n下一行", 9)).toBeNull();
    expect(activeMentionQuery("@" + "x".repeat(31), 32)).toBeNull();
  });
});

describe("activeTrigger(@ 與 #)", () => {
  it("停在 @ 後面:提到人;停在 # 後面:引用", () => {
    expect(activeTrigger("請 @St", 6)).toEqual({ trigger: "@", query: "St", at: 2 });
    expect(activeTrigger("參考 #機構", 7)).toEqual({ trigger: "#", query: "機構", at: 3 });
  });
  it("兩個都有:取離游標最近的那一個", () => {
    expect(activeTrigger("@Alex 看 #T1.1", 13)).toMatchObject({ trigger: "#", query: "T1.1" });
  });
  it("字中間的符號(email、abc#1)不算;換行或太長就放棄;沒有符號是 null", () => {
    expect(activeTrigger("a@b.com", 7)).toBeNull();
    expect(activeTrigger("abc#1", 5)).toBeNull();
    expect(activeTrigger("#abc\n下一行", 7)).toBeNull();
    expect(activeTrigger("#" + "x".repeat(31), 32)).toBeNull();
    expect(activeTrigger("沒有符號", 4)).toBeNull();
  });
});

describe("splitRefs(# 引用)", () => {
  const refs = [
    { kind: "item" as const, id: "i1", label: "機構" },
    { kind: "item" as const, id: "i2", label: "機構設計" },
    { kind: "risk" as const, id: "r1", label: "供貨延遲(風險)" },
  ];
  it("只認 refs 裡有的、而且內文裡還寫著的;名字長的先比", () => {
    const parts = splitRefs("先看 #機構設計 再看 #機構,另外 #沒選過 與 #供貨延遲(風險)。", refs);
    expect(parts.filter((p) => p.kind === "ref").map((p) => (p.kind === "ref" ? p.ref.id : ""))).toEqual(["i2", "i1", "r1"]);
    expect(parts.map((p) => p.text).join("")).toBe("先看 #機構設計 再看 #機構,另外 #沒選過 與 #供貨延遲(風險)。");
  });
  it("沒有引用:整段就是一般文字", () => {
    expect(splitRefs("沒有 # 引用", [])).toEqual([{ kind: "text", text: "沒有 # 引用" }]);
  });
});
