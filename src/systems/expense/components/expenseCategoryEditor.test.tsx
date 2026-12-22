import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExpenseCategoryEditor } from "./ExpenseCategoryEditor";
import { buildTypeRows } from "@/systems/expense/lib/expenseTaxonomy";

const rows = buildTypeRows(
  [
    { code: "6360", name: "材料費", note: "耐用不到 2 年" },
    { code: "6326", name: "雜項購置", note: "", category: "TOOLING" },
  ],
  [
    { id: "a", name: "物料", subject: "6360 材料費" },
    { id: "b", name: "PCB 製作", subject: "6360 材料費" },
    { id: "c", name: "通用", subject: "" },
  ]
);

function html(over: { followDefault?: boolean; invalid?: string[] } = {}) {
  return renderToStaticMarkup(
    <ExpenseCategoryEditor
      scope="PROTO"
      invalid={new Set(over.invalid ?? [])}
      code="A"
      label="樣機製作 (Proto Plan)"
      detail="開發階段樣品製作相關費用"
      defaultLabel="樣機製作 (Proto Plan)"
      defaultDetail="預設說明"
      onLabel={() => {}}
      onDetail={() => {}}
      rows={rows}
      onChange={() => {}}
      followDefault={over.followDefault ?? true}
      onFollowDefault={() => {}}
      flowEditor={<span data-flow-editor>自己的流程</span>}
      onResetSubjects={() => {}}
    />
  );
}

describe("NRE 大項 → 會計科目 → 子項 編輯器", () => {
  it("大項標題列有代碼、可以修改的名稱與說明,以及簽核流程「沿用預設」的勾選", () => {
    const out = html();
    expect(out).toContain('data-nre-category="A"');
    expect(out).toContain('value="樣機製作 (Proto Plan)"');
    expect(out).toContain('data-field="categoryLabel"');
    expect(out).toContain('data-field="categoryDetail"');
    expect(out).toContain('placeholder="預設說明"');
    expect(out).toContain("簽核流程:沿用預設");
    expect(out).not.toContain("data-flow-editor");
  });

  it("取消沿用預設:展開自己的簽核流程編輯器", () => {
    expect(html({ followDefault: false })).toContain("data-flow-editor");
  });

  it("會計科目分成代碼、名稱、備註、預算類別四個欄位,科目那一格跨過它底下所有子項的列", () => {
    const out = html();
    expect(out).toContain('value="6360"');
    expect(out).toContain('value="材料費"');
    expect(out).toContain('value="耐用不到 2 年"');
    expect(out).toContain('rowSpan="3"'); // 6360:兩個子項 + 一列新增子項
    expect(out).toContain('rowSpan="1"'); // 6326:沒有子項,只有新增子項那一列
    expect(out).toMatch(/<option value="TOOLING" selected/);
  });

  it("每個子項一列(項目名稱),每個科目底下有新增子項,最下面有新增會計科目與不指定科目的子項", () => {
    const out = html();
    expect(out).toContain('value="物料"');
    expect(out).toContain('value="PCB 製作"');
    expect(out.match(/data-subitem-add/g)?.length).toBe(3); // 6360、6326、不指定科目
    expect(out).toContain("新增會計科目");
    expect(out).toContain('value="通用"'); // 不指定科目的子項
    expect(out).toContain("不指定科目的子項");
  });

  it("有問題的欄位標紅(aria-invalid),其他欄位不受影響", () => {
    const out = html({ invalid: ["PROTO:ia:sub", "PROTO:s1:code"] });
    expect(out.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(out).toMatch(/data-field-key="PROTO:ia:sub" aria-invalid="true"/);
    expect(out).not.toMatch(/data-field-key="PROTO:ib:sub" aria-invalid/);
  });
});
