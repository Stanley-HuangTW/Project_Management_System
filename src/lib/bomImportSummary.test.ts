import { describe, expect, it } from "vitest";
import { missingPhasesByProduct } from "./bomImportSummary";

const PHASES = ["POC", "EVT1", "EVT2", "DVT", "PVT"];

describe("missingPhasesByProduct", () => {
  it("檔案只有 EVT1、EVT2:說明這個產品缺 POC、DVT、PVT(選到不完整檔案的情況)", () => {
    const out = missingPhasesByProduct(
      [
        { product: "PS30", phaseName: "EVT1" },
        { product: "PS30", phaseName: "EVT2" },
      ],
      PHASES
    );
    expect(out).toEqual(["PS30 沒有 POC、DVT、PVT 的區塊"]);
  });
  it("每個階段都有就不列", () => {
    expect(missingPhasesByProduct(PHASES.map((p) => ({ product: "PS30", phaseName: p })), PHASES)).toEqual([]);
  });
  it("多個產品各自算", () => {
    const out = missingPhasesByProduct(
      [
        { product: "A", phaseName: "POC" },
        { product: "B", phaseName: "EVT1" },
      ],
      ["POC", "EVT1"]
    );
    expect(out).toEqual(["A 沒有 EVT1 的區塊", "B 沒有 POC 的區塊"]);
  });
  it("看板沒有階段、檔案沒有區塊:空", () => {
    expect(missingPhasesByProduct([], PHASES)).toEqual([]);
    expect(missingPhasesByProduct([{ product: "A", phaseName: "POC" }], [])).toEqual([]);
  });
});
