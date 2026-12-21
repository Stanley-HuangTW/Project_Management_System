import { describe, expect, it } from "vitest";
import { noteRefCandidates } from "./todoNoteRefs";
import { parseNoteRefs, toNoteRows, wantedNoteRefs } from "./todoNote";

const refs = {
  boardId: "b1",
  boardName: "看板",
  items: [
    { id: "i1", name: "機構設計", wbsCode: "1.1", groupName: "G", parentId: null, depth: 0 },
    { id: "i2", name: "測試", wbsCode: "2.1", groupName: "G", parentId: null, depth: 0 },
    { id: "i3", name: "測試", wbsCode: "2.2", groupName: "G", parentId: null, depth: 0 },
  ],
  risks: [
    { id: "r1", title: "供料風險", kind: "RISK" as const, status: "OPEN", mantisId: null },
    { id: "r2", title: "機構設計", kind: "ISSUE" as const, status: "OPEN", mantisId: null },
    { id: "r3", title: "螺絲鬆脫", kind: "ISSUE" as const, status: "OPEN", mantisId: 12 },
  ],
};

describe("noteRefCandidates", () => {
  const list = noteRefCandidates(refs);
  const label = (id: string) => list.find((c) => c.id === id)?.label;

  it("同名的工作項前面加 WBS 代號,不同名的維持原名", () => {
    expect(label("i1")).toBe("機構設計");
    expect(label("i2")).toBe("2.1 測試");
    expect(label("i3")).toBe("2.2 測試");
  });

  it("風險跟工作項同名時加類別;Mantis 來的標「問題」", () => {
    expect(label("r1")).toBe("供料風險");
    expect(label("r2")).toBe("機構設計(議題)");
    expect(list.find((c) => c.id === "r3")?.sub).toBe("問題");
  });
});

describe("備註的 # 引用", () => {
  it("只留形狀對、內文裡還寫著 #名字 的,最多 20 個", () => {
    const text = "請看 #機構設計 再說";
    const kept = wantedNoteRefs(text, [
      { kind: "item", id: "i1", label: "機構設計" },
      { kind: "item", id: "i2", label: "已刪掉的字" },
      { kind: "bad", id: "x", label: "機構設計" },
      "garbage",
    ]);
    expect(kept).toEqual([{ kind: "item", id: "i1", label: "機構設計" }]);
    const many = Array.from({ length: 30 }, (_, i) => ({ kind: "item", id: `i${i}`, label: "機構設計" }));
    expect(wantedNoteRefs(text, many)).toHaveLength(20);
  });

  it("讀回資料庫的 refs:壞資料略過,沒有就是空陣列", () => {
    expect(parseNoteRefs(null)).toEqual([]);
    expect(parseNoteRefs({ a: 1 })).toEqual([]);
    expect(parseNoteRefs([{ kind: "risk", id: "r1", label: "供料風險" }, { kind: "item" }])).toEqual([{ kind: "risk", id: "r1", label: "供料風險" }]);
  });

  it("備註列帶出 refs", () => {
    const rows = toNoteRows(
      [{ id: "n1", text: "#機構設計", authorId: null, legacy: false, refs: [{ kind: "item", id: "i1", label: "機構設計" }], createdAt: new Date(0), updatedAt: new Date(0) }],
      new Map()
    );
    expect(rows[0].refs).toEqual([{ kind: "item", id: "i1", label: "機構設計" }]);
  });
});
