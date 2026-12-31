import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const redirectOf = async (path: string) => {
  const response = await proxy(new NextRequest(`http://localhost${path}`));
  return new URL(response.headers.get("location")!);
};

describe("proxy 沒登入時轉去登入頁", () => {
  it("帶著原本要去的頁面與查詢字串", async () => {
    const url = await redirectOf("/issues/new/quick?from=qr");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe("/issues/new/quick?from=qr");
  });

  it("首頁不帶 next", async () => {
    expect((await redirectOf("/")).search).toBe("");
  });

  it("使用者回報附件的上傳路徑一律 404", async () => {
    const response = await proxy(new NextRequest("http://localhost/uploads/feedback/a/b.pdf"));
    expect(response.status).toBe(404);
  });
});
