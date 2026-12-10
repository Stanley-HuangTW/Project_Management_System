import { describe, expect, it } from "vitest";
import { TODO_NOTE_MAX, TODO_TEXT_MAX, noteForLog, normalizeNoteEntry, normalizeTodoText, toNoteRows } from "./todoNote";

describe("normalizeNoteEntry", () => {
  it("trims the note", () => {
    expect(normalizeNoteEntry("  已寄出報價單  ")).toEqual({ text: "已寄出報價單" });
  });

  it("an empty / whitespace-only / null note is refused (delete the entry instead)", () => {
    expect(normalizeNoteEntry("")).toHaveProperty("error");
    expect(normalizeNoteEntry("   \n ")).toHaveProperty("error");
    expect(normalizeNoteEntry(null)).toHaveProperty("error");
  });

  it("keeps line breaks inside the note", () => {
    expect(normalizeNoteEntry("第一行\n第二行")).toEqual({ text: "第一行\n第二行" });
  });

  it("accepts exactly the limit and rejects one over", () => {
    expect(normalizeNoteEntry("a".repeat(TODO_NOTE_MAX))).toEqual({ text: "a".repeat(TODO_NOTE_MAX) });
    expect(normalizeNoteEntry("a".repeat(TODO_NOTE_MAX + 1))).toHaveProperty("error");
  });
});

describe("normalizeTodoText", () => {
  it("trims the name", () => {
    expect(normalizeTodoText("  訂治具  ")).toEqual({ text: "訂治具" });
  });

  it("folds line breaks into a single space", () => {
    expect(normalizeTodoText("第一行\n  第二行\r\n第三行")).toEqual({ text: "第一行 第二行 第三行" });
  });

  it("rejects an empty name", () => {
    expect(normalizeTodoText("")).toHaveProperty("error");
    expect(normalizeTodoText("  \n ")).toHaveProperty("error");
  });

  it("accepts exactly the limit and rejects one over", () => {
    expect(normalizeTodoText("a".repeat(TODO_TEXT_MAX))).toEqual({ text: "a".repeat(TODO_TEXT_MAX) });
    expect(normalizeTodoText("a".repeat(TODO_TEXT_MAX + 1))).toHaveProperty("error");
  });
});

describe("noteForLog", () => {
  it("truncates a long note", () => {
    expect(noteForLog("a".repeat(100))).toBe(`${"a".repeat(80)}…`);
    expect(noteForLog("短備註")).toBe("短備註");
  });
});

describe("toNoteRows", () => {
  const at = (iso: string) => new Date(iso);
  const entry = (id: string, createdAt: string, extra: Partial<{ authorId: string | null; legacy: boolean; updatedAt: string }> = {}) => ({
    id,
    text: `備註 ${id}`,
    authorId: "authorId" in extra ? (extra.authorId ?? null) : "u1",
    legacy: extra.legacy ?? false,
    createdAt: at(createdAt),
    updatedAt: at(extra.updatedAt ?? createdAt),
  });
  const names = new Map([["u1", "王小明"]]);

  it("orders by creation time, oldest first, and does not touch the input", () => {
    const input = [entry("b", "2026-12-10T05:00:00Z"), entry("a", "2026-12-09T05:00:00Z")];
    expect(toNoteRows(input, names).map((r) => r.id)).toEqual(["a", "b"]);
    expect(input.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("resolves the author's name; an unknown or missing author is null", () => {
    const rows = toNoteRows([entry("a", "2026-12-09T05:00:00Z"), entry("b", "2026-12-09T06:00:00Z", { authorId: null }), entry("c", "2026-12-09T07:00:00Z", { authorId: "gone" })], names);
    expect(rows.map((r) => r.authorName)).toEqual(["王小明", null, null]);
  });

  it("carries the legacy flag and the update time", () => {
    const [row] = toNoteRows([entry("a", "2026-12-09T05:00:00Z", { legacy: true, updatedAt: "2026-12-10T01:00:00Z" })], names);
    expect(row).toMatchObject({ legacy: true, createdAt: "2026-12-09T05:00:00.000Z", updatedAt: "2026-12-10T01:00:00.000Z" });
  });
});
