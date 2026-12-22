import { describe, expect, it } from "vitest";
import { taipeiDateTime } from "./taipeiDateTime";

describe("taipeiDateTime", () => {
  it("UTC 19:00 是台北隔天 03:00", () => {
    expect(taipeiDateTime("2026-12-21T19:00:23Z")).toBe("2026-12-22 03:00:23");
    expect(taipeiDateTime(new Date("2026-12-22T01:02:03Z"))).toBe("2026-12-22 09:02:03");
  });
});
