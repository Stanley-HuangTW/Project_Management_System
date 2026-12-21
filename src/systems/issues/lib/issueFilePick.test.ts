import { describe, expect, it } from "vitest";
import { acceptPickedFiles } from "./issueFilePick";
import { MAX_ISSUE_FILE_SIZE, MAX_ISSUE_FILES } from "./issueTypes";

const file = (name: string, size: number) => ({ name, size }) as File;

describe("acceptPickedFiles", () => {
  it("accepts normal files of any type and keeps the ones already picked", () => {
    const first = file("a.pdf", 10);
    const out = acceptPickedFiles([first], [file("b.xlsx", 20), file("c.jpg", 30)] as unknown as FileList);
    expect(out.files.map((f) => f.name)).toEqual(["a.pdf", "b.xlsx", "c.jpg"]);
    expect(out.problems).toEqual([]);
  });
  it("rejects empty and oversized files with the reason, but keeps the rest", () => {
    const out = acceptPickedFiles([], [file("empty.csv", 0), file("big.docx", MAX_ISSUE_FILE_SIZE + 1), file("ok.png", 5)] as unknown as FileList);
    expect(out.files.map((f) => f.name)).toEqual(["ok.png"]);
    expect(out.problems).toHaveLength(2);
    expect(out.problems[0]).toContain("empty.csv");
    expect(out.problems[1]).toContain("big.docx");
  });
  it("stops at the per-case file limit", () => {
    const current = Array.from({ length: MAX_ISSUE_FILES }, (_, i) => file(`f${i}.pdf`, 1));
    const out = acceptPickedFiles(current, [file("one-too-many.pdf", 1)] as unknown as FileList);
    expect(out.files).toHaveLength(MAX_ISSUE_FILES);
    expect(out.problems[0]).toContain("one-too-many.pdf");
  });
  it("does nothing when nothing was picked", () => {
    expect(acceptPickedFiles([file("a.pdf", 1)], null).files).toHaveLength(1);
  });
});
