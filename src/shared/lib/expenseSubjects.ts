/**
 * 會計科目(代碼、名稱、備註、預算類別)的純邏輯。費用申請系統的申請明細與設定頁、專案管理系統的 NRE 報價單都用同一份科目清單,
 * 所以放在 shared。科目存成一個字串「代碼 名稱」(subjectKey),例如「6360 材料費」;沒有代碼的就只有名稱。
 * 清單在費用申請系統的設定頁維護(ExpenseTypeConfig.subjects),沒設定過就用這裡的預設。
 */

/** 有科目清單的費用類別(費用申請的 A–E):A 樣機製作 PROTO、B 物料設備-測試 EQUIPMENT、C 模具與治具 TOOLING、D 委外與認證 THIRD_PARTY、E 出差 TRAVEL。 */
export type ExpenseSubjectType = "PROTO" | "EQUIPMENT" | "TOOLING" | "THIRD_PARTY" | "TRAVEL";

export const MAX_SUBJECTS_PER_TYPE = 50;

/** NRE 大項(I01–I05)內建的代碼、名稱(中文 + 英文)與說明;管理者可以在費用申請的設定頁改名稱與說明(存在 ExpenseTypeConfig)。 */
export const DEFAULT_CATEGORY_INFO: Record<ExpenseSubjectType, { code: string; name: string; detail: string }> = {
  PROTO: { code: "I01", name: "樣機製作 (Proto Plan)", detail: "開發階段樣品製作相關費用,如:物料、PCB 製作、機台模型購買、客製件單體 / 模具費用。" },
  EQUIPMENT: { code: "I02", name: "物料設備-測試 (Material & Equipment / 雜費)", detail: "RD 測試用設備與材料、競品(工程分析 / 拆解研究)、市場宣傳 / 文宣費用、工廠生產用設備 / 治具。" },
  TOOLING: { code: "I03", name: "模具與治具 (Tooling)", detail: "模具廠商費用(開模 / 開模相關治具)。" },
  THIRD_PARTY: { code: "I04", name: "委外與認證 (3rd Party Services)", detail: "委外設計費用(勞務費 / NRE)、委外認證費用。" },
  TRAVEL: { code: "I05", name: "出差費用 (Travel Expenses)", detail: "國內外出差相關費用。" },
};

export const MAX_CATEGORY_NAME = 60;
export const MAX_CATEGORY_DETAIL = 300;

/**
 * 沒有設定時各類申請的會計科目清單:會計提供的研發費用科目(63 開頭)與常用的資本化設備科目(16 開頭),是經常用到的,
 * 實際用哪個仍視狀況;生產(5 開頭)、業務行銷(61 開頭)、管理費用(62 開頭)的科目有需要再到設定頁新增。
 */
export const DEFAULT_SUBJECTS: Record<ExpenseSubjectType, string[]> = {
  PROTO: ["6360 材料費", "6326 雜項購置", "1681 研發測試用設備成本", "1636 模具設備成本"],
  EQUIPMENT: ["6360 材料費", "6117 廣告費", "6326 雜項購置", "1681 研發測試用設備成本", "1661 試驗設備成本"],
  TOOLING: ["1636 模具設備成本", "6326 雜項購置"],
  THIRD_PARTY: ["6390-01 勞務費(申報扣繳)", "6390-02 勞務費(非申報扣繳)", "委外認證費用"],
  TRAVEL: [
    "6313-01 國外旅費-交通費",
    "6313-02 國外旅費-住宿費",
    "6313-03 國外旅費-日支費",
    "6313-04 國外旅費-其他",
    "6313-06 國內旅費-交通費",
    "6313-07 國內旅費-住宿費",
    "6313-08 國內旅費-日支費",
    "6313-09 國內旅費-其他",
    "6315 郵電費",
    "6319-03 保險費-旅平險",
    "6320 交際費",
  ],
};

/** 會計科目字串「6360 材料費」拆成會計代碼與科目名稱;沒有代碼(例如「委外認證費用」)代碼就是空的。存的仍是一個字串,舊的申請與下拉選單不受影響。 */
export function splitSubject(subject: string): { code: string; name: string } {
  const s = subject.trim();
  if (/^\d[\d-]*$/.test(s)) return { code: s, name: "" };
  const m = s.match(/^(\d[\d-]*)\s+(.+)$/);
  return m ? { code: m[1], name: m[2] } : { code: "", name: s };
}

/** 會計代碼與科目名稱合成一個科目字串(代碼在前);代碼空白就只有名稱。 */
export function joinSubject(code: string, name: string): string {
  const c = code.trim();
  const n = name.trim();
  return c && n ? `${c} ${n}` : c || n;
}

/** 一個會計科目:會計代碼、科目名稱、備註(給申請人看的提示,例如什麼情況選這個科目)。申請明細上存的科目是「代碼 名稱」一個字串(subjectKey)。 */
export type SubjectDef = { code: string; name: string; note: string; /** 這個科目記進專案預算的哪個類別;沒填就用申請類別的預設(例如 D 委外與認證預設記「委外」,委外認證費用要記「驗證與認證」)。 */ category?: SpendCategory };

/** 專案預算的費用類別(不含人力:人力成本由核准工時自動算)。 */
export type SpendCategory = "MATERIAL" | "TOOLING" | "OUTSOURCING" | "CERTIFICATION" | "TRAVEL" | "OTHER";
export const SPEND_CATEGORIES: SpendCategory[] = ["MATERIAL", "TOOLING", "CERTIFICATION", "OUTSOURCING", "TRAVEL", "OTHER"];
export const SPEND_CATEGORY_LABELS: Record<SpendCategory, string> = {
  MATERIAL: "樣機製作",
  TOOLING: "模具與治具",
  CERTIFICATION: "委外認證",
  OUTSOURCING: "委外設計",
  TRAVEL: "出差費用",
  OTHER: "物料設備-測試",
};

export const subjectKey = (d: Pick<SubjectDef, "code" | "name">): string => joinSubject(d.code, d.name);
export const subjectKeys = (defs: SubjectDef[]): string[] => defs.map(subjectKey);

/** 預設科目的備註(會計提供的資本化 / 費用化大原則與扣繳說明)。 */
export const DEFAULT_SUBJECT_NOTES: Record<string, string> = {
  "6360 材料費": "耐用年限不及 2 年的費用化項目(樣機物料、PCB 製作、測試用材料等)",
  "6326 雜項購置": "耐用年限 2 年以上、單項金額不超過 8 萬元的費用化項目",
  "1636 模具設備成本": "資本化:耐用超過 2 年,單項 8 萬元以上(或單項不到 8 萬但整批超過 8 萬)",
  "1661 試驗設備成本": "資本化:耐用超過 2 年,單項 8 萬元以上(或單項不到 8 萬但整批超過 8 萬)",
  "1681 研發測試用設備成本": "資本化:耐用超過 2 年,單項 8 萬元以上(或單項不到 8 萬但整批超過 8 萬)",
  "6117 廣告費": "市場宣傳 / 文宣費用",
  "6390-01 勞務費(申報扣繳)": "委外設計勞務費,需申報扣繳",
  "6390-02 勞務費(非申報扣繳)": "委外設計勞務費,免申報扣繳",
  委外認證費用: "委外認證費用:預算記在「委外認證」類別",
};

/** 預設科目記進預算的類別(跟申請類別的預設不同的才列)。 */
export const DEFAULT_SUBJECT_CATEGORIES: Record<string, SpendCategory> = { 委外認證費用: "CERTIFICATION" };

/** 沒有設定時某一類申請的會計科目(含備註)。 */
export function defaultSubjectDefs(type: ExpenseSubjectType): SubjectDef[] {
  return DEFAULT_SUBJECTS[type].map((s) => ({ ...splitSubject(s), note: DEFAULT_SUBJECT_NOTES[s] ?? "", ...(DEFAULT_SUBJECT_CATEGORIES[s] ? { category: DEFAULT_SUBJECT_CATEGORIES[s] } : {}) }));
}

/**
 * 整理會計科目清單(資料庫裡存的或設定頁送來的):舊的存法是「代碼 名稱」字串,新的是 { code, name, note };
 * 去空白、代碼與名稱都空的丟掉、同一個科目(代碼 + 名稱)只留一個、太長的截掉;不是陣列就回空陣列。
 */
export function normalizeSubjects(input: unknown): SubjectDef[] {
  if (!Array.isArray(input)) return [];
  const out: SubjectDef[] = [];
  const seen = new Set<string>();
  for (const v of input) {
    let def: SubjectDef | null = null;
    if (typeof v === "string") def = { ...splitSubject(v.slice(0, 40)), note: "", ...(DEFAULT_SUBJECT_CATEGORIES[v.trim()] ? { category: DEFAULT_SUBJECT_CATEGORIES[v.trim()] } : {}) };
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
      const category = SPEND_CATEGORIES.includes(o.category as SpendCategory) ? (o.category as SpendCategory) : undefined;
      def = { code: str(o.code, 12), name: str(o.name, 27), note: str(o.note, 200), ...(category ? { category } : {}) };
    }
    if (!def) continue;
    const key = subjectKey(def);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(def);
  }
  return out.slice(0, MAX_SUBJECTS_PER_TYPE);
}
