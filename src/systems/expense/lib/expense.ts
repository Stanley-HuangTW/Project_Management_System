/**
 * 費用申請系統的規則。純函式,不碰資料庫:申請類型、簽核關卡的組法、誰現在能簽。
 *
 * 簽核是「依序」的:一關簽完才輪到下一關,任何一關退回整張就退回。每一種申請要簽哪些關、順序,都可以在
 * 費用申請系統的設定頁調整,而且每一關的「誰來簽」不是寫死的:
 *   - 專案角色:這個專案(階段)上掛了某個角色的人(PMD、Project Leader、各職能 DM、PMM…);
 *   - 組織單位:選一個組織單位,由它的主管(與可代簽的副主管)簽;
 *   - 直屬主管:申請人往上第幾階主管;
 *   - 指定人員:指定某一個人(例如總經理)。
 * 每一關還可以設「金額超過 N 元才需要簽」(例如總經理超過 3000 元才簽),不設就是一律要簽。
 */
import type { CostCategory } from "@prisma/client";
import type { GroupRole } from "@prisma/client";

/** 申請類別(畫面上的 A–E):樣機製作、物料設備-測試、模具與治具、委外與認證、出差費用。 */
export type ExpenseRequestType = "PROTO" | "EQUIPMENT" | "TOOLING" | "THIRD_PARTY" | "TRAVEL";
/** 關卡的種類。PM / PL / GM 是舊版固定關卡(以前送出的申請上還有),新的設定只用 ROLE / ORG_UNIT / SUPERVISOR / USER。 */
export type ExpenseStepKind = "PM" | "PL" | "SUPERVISOR" | "GM" | "ROLE" | "ORG_UNIT" | "USER";
export type ExpenseRequestStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELED" | "SETTLING" | "SETTLED";

export const EXPENSE_TYPES: ExpenseRequestType[] = ["PROTO", "EQUIPMENT", "TOOLING", "THIRD_PARTY", "TRAVEL"];

/** 各類別的名稱(中文 + 英文)與說明;F 人力費用由專案管理的人力表預估,在設定表格只列出、不能在這裡申請。 */
export const EXPENSE_CATEGORY_INFO: Record<ExpenseRequestType | "MANPOWER", { code: string; name: string; detail: string }> = {
  PROTO: { code: "A", name: "樣機製作 (Proto Plan)", detail: "開發階段樣品製作相關費用,如:物料、PCB 製作、機台模型購買、客製件單體 / 模具費用。" },
  EQUIPMENT: { code: "B", name: "物料設備-測試 (Material & Equipment / 雜費)", detail: "RD 測試用設備與材料、競品(工程分析 / 拆解研究)、市場宣傳 / 文宣費用、工廠生產用設備 / 治具。" },
  TOOLING: { code: "C", name: "模具與治具 (Tooling)", detail: "模具廠商費用(開模 / 開模相關治具)。" },
  THIRD_PARTY: { code: "D", name: "委外與認證 (3rd Party Services)", detail: "委外設計費用(勞務費 / NRE)、委外認證費用。" },
  TRAVEL: { code: "E", name: "出差費用 (Travel Expenses)", detail: "國內外出差相關費用。" },
  MANPOWER: { code: "F", name: "人力費用 (Manpower)", detail: "內部員工開發時程預估:依專案管理的人力表預估審核,不在這裡申請。" },
};

/**
 * 專案管理系統 NRE 報價單的類別 → 費用申請類型。研發人力工時是 F 人力費用(由人力表預估審核,不能在這裡申請),所以是 null。
 * 驗證與認證、委託開發都歸 D 委外與認證。
 */
export const NRE_TO_EXPENSE_TYPE: Record<string, ExpenseRequestType | null> = {
  PROTOTYPE: "PROTO",
  TOOLING: "TOOLING",
  COMMISSIONED: "THIRD_PARTY",
  CERTIFICATION: "THIRD_PARTY",
  LABOUR: null,
};

/** 從 NRE 帶過來時,明細預先選哪個會計科目(要在該類別的科目清單裡才採用,不在就留空請申請人選)。 */
export const NRE_SUBJECT_HINT: Record<string, string> = {
  PROTOTYPE: "6360 材料費",
};

/** 畫面上的類別名稱:「A 樣機製作 (Proto Plan)」。 */
export const EXPENSE_TYPE_LABELS = Object.fromEntries(EXPENSE_TYPES.map((t) => [t, `${EXPENSE_CATEGORY_INFO[t].code} ${EXPENSE_CATEGORY_INFO[t].name}`])) as Record<ExpenseRequestType, string>;

/** 申請類型入帳的費用類別(跟專案管理系統預算頁的類別一致)。 */
export const EXPENSE_TYPE_CATEGORY: Record<ExpenseRequestType, CostCategory> = {
  PROTO: "MATERIAL",
  EQUIPMENT: "OTHER",
  TOOLING: "TOOLING",
  THIRD_PARTY: "OUTSOURCING",
  TRAVEL: "TRAVEL",
};

/** 舊版固定關卡的稱呼:以前送出、沒有存關卡名稱的申請用這個顯示。 */
export const EXPENSE_STEP_LABELS: Record<ExpenseStepKind, string> = {
  PM: "Project Manager(PMD)",
  PL: "Project Leader",
  SUPERVISOR: "直屬主管",
  GM: "總經理",
  ROLE: "專案角色",
  ORG_UNIT: "組織單位主管",
  USER: "指定人員",
};
/** 進度條上的短稱(舊的申請沒有存名稱時用)。 */
export const EXPENSE_STEP_SHORT: Record<ExpenseStepKind, string> = { PM: "PM", PL: "PL", SUPERVISOR: "直屬主管", GM: "總經理", ROLE: "專案角色", ORG_UNIT: "單位主管", USER: "指定人員" };

/**
 * 一張申請有兩個階段:核准 = 「預估」(總經理同意這筆費用會產生,但錢還沒花,預算裡記成已承諾);
 * 核銷 = 「已發生」(已向公司 ERP 請款、費用已經產生,預算裡記成實際支出)。標籤直接把這兩階段寫清楚。
 */
export const EXPENSE_STATUS_LABELS: Record<ExpenseRequestStatus, string> = {
  DRAFT: "草稿",
  PENDING: "簽核中",
  APPROVED: "已核准・尚未發生",
  REJECTED: "已退回",
  CANCELED: "已撤回",
  SETTLING: "核銷中・超過預估,等再次同意",
  SETTLED: "已請款・費用已發生",
};

/** 專案角色在簽核關卡上的稱呼(設定頁的下拉與預設名稱)。 */
export const ROLE_STEP_LABELS: Record<GroupRole, string> = {
  TEAM_LEADER: "Project Leader",
  PMD: "PMD",
  SW_DM: "SW DM",
  HW_DM: "EE DM",
  ME_DM: "ME DM",
  QA: "QA DM",
  PM_DM: "PM DM",
  PMM: "PMM",
};
export const EXPENSE_ROLES: GroupRole[] = ["PMD", "TEAM_LEADER", "SW_DM", "HW_DM", "ME_DM", "QA", "PM_DM", "PMM"];

export const DEFAULT_GM_THRESHOLD = 3000;
export const MAX_SUPERVISOR_LEVEL = 5;

/**
 * 一關的設定。label 是自己取的名稱(不填就依內容自動取名);amountOver 有值就是「申請金額超過這個數字才要簽」。
 */
export type StepDef =
  | { kind: "ROLE"; role: GroupRole; label?: string; amountOver?: number | null }
  | { kind: "ORG_UNIT"; orgNodeId: string; label?: string; amountOver?: number | null }
  | { kind: "SUPERVISOR"; level?: number; label?: string; amountOver?: number | null }
  | { kind: "USER"; userId: string; label?: string; amountOver?: number | null };

const SUPERVISOR_LEVEL_LABELS = ["直屬主管", "二階主管", "三階主管", "四階主管", "五階主管"];

/** 這一關的名稱:自己取的優先,沒有就依內容(角色、單位名稱、第幾階主管、人名)自動取。 */
export function stepDefLabel(def: StepDef, names: { orgName?: string | null; userName?: string | null } = {}): string {
  const own = def.label?.trim();
  if (own) return own;
  switch (def.kind) {
    case "ROLE":
      return ROLE_STEP_LABELS[def.role];
    case "ORG_UNIT":
      return `${names.orgName ?? "(已刪除的單位)"}主管`;
    case "SUPERVISOR":
      return SUPERVISOR_LEVEL_LABELS[(def.level ?? 1) - 1] ?? `${def.level} 階主管`;
    case "USER":
      return names.userName ?? "(未指定)";
  }
}

/**
 * 內建的預設簽核流程:PMD → Project Leader → 研發處主管 → 總經理(指定人員),依序、每一關都簽。
 * gmUserId 是總經理、rdOrgNodeId 是「研發處」這個組織單位(找不到就留空,送審時會提醒指定)。
 * 管理者可以在設定頁改這份預設,各類別沿用它。
 */
export function defaultStepDefs(gmUserId: string | null, rdOrgNodeId: string | null = null): StepDef[] {
  return [
    { kind: "ROLE", role: "PMD" },
    { kind: "ROLE", role: "TEAM_LEADER" },
    { kind: "ORG_UNIT", orgNodeId: rdOrgNodeId ?? "", label: "研發處主管" },
    { kind: "USER", userId: gmUserId ?? "", label: "總經理" },
  ];
}

/** 舊版設定(固定四種關卡 + 一個總經理門檻)換成新的:資料庫裡還沒有新設定的類型用。 */
export function legacyStepDefs(steps: string[], gmThreshold: number, gmUserId: string | null): StepDef[] {
  const out: StepDef[] = [];
  for (const k of steps) {
    if (k === "PM") out.push({ kind: "ROLE", role: "PMD" });
    else if (k === "PL") out.push({ kind: "ROLE", role: "TEAM_LEADER" });
    else if (k === "SUPERVISOR") out.push({ kind: "SUPERVISOR", level: 1 });
    else if (k === "GM") out.push({ kind: "USER", userId: gmUserId ?? "", label: "總經理", amountOver: gmThreshold });
  }
  return out;
}

const cleanLabel = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : undefined);
const cleanOver = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000_000 ? v : null);

/** 整理設定頁送來(或資料庫裡存的)的關卡:只留格式對的,欄位補齊。認不得的整關丟掉。 */
export function normalizeStepDefs(input: unknown): StepDef[] {
  if (!Array.isArray(input)) return [];
  const out: StepDef[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const common = { label: cleanLabel(o.label), amountOver: cleanOver(o.amountOver) };
    if (o.kind === "ROLE" && EXPENSE_ROLES.includes(o.role as GroupRole)) out.push({ kind: "ROLE", role: o.role as GroupRole, ...common });
    else if (o.kind === "ORG_UNIT" && typeof o.orgNodeId === "string" && o.orgNodeId) out.push({ kind: "ORG_UNIT", orgNodeId: o.orgNodeId, ...common });
    else if (o.kind === "SUPERVISOR") {
      const level = typeof o.level === "number" && Number.isInteger(o.level) && o.level >= 1 && o.level <= MAX_SUPERVISOR_LEVEL ? o.level : 1;
      out.push({ kind: "SUPERVISOR", level, ...common });
    } else if (o.kind === "USER" && typeof o.userId === "string") out.push({ kind: "USER", userId: o.userId, ...common });
  }
  return out;
}

export function formatExpenseNumber(n: number): string {
  return `EX-${String(n).padStart(4, "0")}`;
}

/** 解析好的一關:設定、顯示名稱、這一關誰能簽(userId;專案角色是這個專案上掛了角色的人,組織單位是主管與可代簽的副主管…)。 */
export type ResolvedStep = { def: StepDef; label: string; holders: string[] };

export type PlannedStep = { order: number; kind: ExpenseStepKind; label: string; approverIds: string[] };

export type StepPlan = {
  steps: PlannedStep[];
  /** 送不出去的原因(專案沒設 PMD、單位沒有主管、沒指定總經理…)。有就不能送審,不然會讓申請繞過那一關。 */
  problems: string[];
  /** 略過的關卡與原因(申請人自己就是那一關、金額沒超過門檻…),給畫面說明用。 */
  skipped: { label: string; reason: string }[];
};

function problemOf(step: ResolvedStep): string {
  switch (step.def.kind) {
    case "ROLE":
      return `這個專案還沒有設定「${step.label}」,請到專案管理系統的「分組角色設定」指定`;
    case "ORG_UNIT":
      return `「${step.label}」:這個組織單位還沒有設定主管(或單位已被刪除),請到組織架構圖設定`;
    case "USER":
      return `還沒有指定「${step.label}」是誰,請管理者到「簽核設定」指定`;
    case "SUPERVISOR":
      return `申請人沒有「${step.label}」`;
  }
}

/**
 * 依設定組出這張申請單要簽的關卡。每一關:
 * - 設了「金額超過 N 元才簽」而這張沒超過,略過。
 * - 沒有人能簽:直屬主管(申請人頭上沒有那一階)略過;專案角色 / 組織單位 / 指定人員沒有人,送不出去(不然會讓申請繞過那一關)。
 * - 能簽的人只有申請人自己,略過(自己不簽自己);有別人在就留下別人。
 * - 這一關的人已經是前面某一關唯一的簽核人,略過(同一個人又是 PMD 又是 Project Leader,不用簽兩次)。
 * 全部略過 = 不需要簽核,送出就核准。
 */
export function planSteps(args: { steps: ResolvedStep[]; amount: number; applicantId: string }): StepPlan {
  const { amount, applicantId } = args;
  const steps: PlannedStep[] = [];
  const problems: string[] = [];
  const skipped: StepPlan["skipped"] = [];
  const soloApprovers = new Set<string>();

  for (const step of args.steps) {
    const over = step.def.amountOver;
    if (over !== null && over !== undefined && amount <= over) {
      skipped.push({ label: step.label, reason: `金額 ${amount} 元沒有超過 ${over} 元,不用「${step.label}」簽核` });
      continue;
    }
    const raw = [...new Set(step.holders)];
    if (raw.length === 0) {
      if (step.def.kind === "SUPERVISOR") skipped.push({ label: step.label, reason: `申請人沒有「${step.label}」` });
      else problems.push(problemOf(step));
      continue;
    }
    const candidates = raw.filter((id) => id !== applicantId);
    if (candidates.length === 0) {
      skipped.push({ label: step.label, reason: "申請人自己就是這一關,不簽自己的申請" });
      continue;
    }
    if (candidates.length === 1 && soloApprovers.has(candidates[0])) {
      skipped.push({ label: step.label, reason: "這一關的簽核人已經在前面簽過" });
      continue;
    }
    if (candidates.length === 1) soloApprovers.add(candidates[0]);
    steps.push({ order: steps.length + 1, kind: step.def.kind, label: step.label, approverIds: candidates });
  }
  return { steps, problems, skipped };
}

export type StepState = { order: number; kind: ExpenseStepKind; label?: string; approverIds: string[]; decision: "APPROVED" | "REJECTED" | null };

/** 一關顯示的稱呼:存了名稱用名稱,舊的申請沒有就用舊版固定關卡的稱呼。 */
export function stepDisplayLabel(s: { kind: ExpenseStepKind; label?: string | null }): string {
  return s.label?.trim() || EXPENSE_STEP_LABELS[s.kind];
}

/** 現在輪到哪一關:第一個還沒有結果的。全部簽完或已有人退回就是 null。 */
export function currentStep<T extends StepState>(steps: T[]): T | null {
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  for (const s of ordered) {
    if (s.decision === "REJECTED") return null;
    if (s.decision === null) return s;
  }
  return null;
}

/** 這個人現在能不能簽這張(輪到的那一關、而且他是那一關的簽核人之一)。 */
export function canSignNow(steps: StepState[], status: ExpenseRequestStatus, userId: string): boolean {
  if (status !== "PENDING") return false;
  const cur = currentStep(steps);
  return !!cur && cur.approverIds.includes(userId);
}

/** 「PM 已簽 → 目前等 PL → 直屬主管」這樣的一句進度。 */
export function progressText(steps: StepState[], status: ExpenseRequestStatus): string {
  if (steps.length === 0) return status === "APPROVED" ? "不需要簽核" : "";
  const ordered = [...steps].sort((a, b) => a.order - b.order);
  const cur = status === "PENDING" ? currentStep(ordered) : null;
  return ordered
    .map((s) => {
      const name = s.label?.trim() || EXPENSE_STEP_SHORT[s.kind];
      if (s.decision === "APPROVED") return `${name} 已簽`;
      if (s.decision === "REJECTED") return `${name} 退回`;
      return cur?.order === s.order ? `${name} 簽核中` : `${name} 待簽`;
    })
    .join(" → ");
}

/** 一列明細:一個會計科目與金額(台幣,元)。預估與實際用同一種格式。 */
export type ExpenseLine = { subject: string; amount: number; note?: string };

export const MAX_EXPENSE_LINES = 30;
export const MAX_SUBJECTS_PER_TYPE = 50;

/**
 * 沒有設定時各類申請的會計科目清單:會計提供的研發費用科目(63 開頭)與常用的資本化設備科目(16 開頭),是經常用到的,
 * 實際用哪個仍視狀況;生產(5 開頭)、業務行銷(61 開頭)、管理費用(62 開頭)的科目有需要再到設定頁新增。
 */
export const DEFAULT_SUBJECTS: Record<ExpenseRequestType, string[]> = {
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

/** 設備、模具、材料類的申請,在明細上方提示怎麼選資本化或費用化的科目(會計的大原則,實際仍以會計說明為準)。 */
const CAPITALIZATION_HINT =
  "選科目的大原則:耐用超過 2 年、單項 8 萬元以上(或單項不到 8 萬但整批超過 8 萬)→ 資本化,選 16 開頭的設備成本(1636 模具設備成本、1661 試驗設備成本、1681 研發測試用設備成本);耐用 2 年以上但不超過 8 萬元 → 費用化 6326 雜項購置;耐用不到 2 年 → 6360 材料費。公司內部領用機器測試 / DEMO:PVT 資本化(耐用 2 年),PRE-PVT 費用化(雜項購置)。實際科目仍視狀況,以會計說明為準。";
export const SUBJECT_HINTS: Partial<Record<ExpenseRequestType, string>> = {
  PROTO: CAPITALIZATION_HINT,
  EQUIPMENT: CAPITALIZATION_HINT,
  TOOLING: CAPITALIZATION_HINT,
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
  MATERIAL: "材料",
  TOOLING: "模具與治具",
  CERTIFICATION: "驗證與認證",
  OUTSOURCING: "委託開發(委外)",
  TRAVEL: "差旅",
  OTHER: "其他",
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
  委外認證費用: "委外認證費用:預算記在「驗證與認證」類別",
};

/** 預設科目記進預算的類別(跟申請類別的預設不同的才列)。 */
export const DEFAULT_SUBJECT_CATEGORIES: Record<string, SpendCategory> = { 委外認證費用: "CERTIFICATION" };

/** 沒有設定時某一類申請的會計科目(含備註)。 */
export function defaultSubjectDefs(type: ExpenseRequestType): SubjectDef[] {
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

/**
 * 這張申請記進預算的費用類別:每一列的科目有指定預算類別就用它,沒有就用申請類別的預設;
 * 所有列都得是同一個類別(一張申請在預算裡只記一個類別),不一樣就回錯誤,請申請人分成兩張。
 */
export function resolveRequestCategory(type: ExpenseRequestType, subjects: string[], defs: SubjectDef[]): { category: SpendCategory } | { error: string } {
  const found = new Set<SpendCategory>();
  for (const s of subjects) found.add(defs.find((d) => subjectKey(d) === s)?.category ?? (EXPENSE_TYPE_CATEGORY[type] as SpendCategory));
  if (found.size === 0) found.add(EXPENSE_TYPE_CATEGORY[type] as SpendCategory);
  if (found.size > 1) return { error: `這張申請的科目分屬不同的預算類別(${[...found].map((c) => SPEND_CATEGORY_LABELS[c]).join("、")}),請分成兩張申請` };
  return { category: [...found][0] };
}

/** 整理明細(資料庫裡存的或畫面送來的):格式不對的整列丟掉,金額四捨五入成整數,科目與備註去空白。 */
export function normalizeLines(input: unknown): ExpenseLine[] {
  if (!Array.isArray(input)) return [];
  const out: ExpenseLine[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const amount = typeof o.amount === "number" ? Math.round(o.amount) : NaN;
    if (typeof o.subject !== "string" || !Number.isFinite(amount)) continue;
    const note = typeof o.note === "string" && o.note.trim() ? o.note.trim().slice(0, 200) : undefined;
    out.push({ subject: o.subject.trim().slice(0, 40), amount, ...(note ? { note } : {}) });
  }
  return out;
}

export const sumLines = (lines: ExpenseLine[]): number => lines.reduce((t, l) => t + l.amount, 0);

/** 「交通 1,000、住宿 2,000」:寫進預算紀錄的說明用。同一個科目多列會合併。 */
export function describeLines(lines: ExpenseLine[]): string {
  const bySubject = new Map<string, number>();
  for (const l of lines) bySubject.set(l.subject, (bySubject.get(l.subject) ?? 0) + l.amount);
  return [...bySubject].map(([subject, amount]) => `${subject} ${amount.toLocaleString("zh-TW")}`).join("、");
}

/**
 * 檢查明細:至少一列、不超過上限、每列要有科目與大於 0 的整數金額。allowed 有給就要求科目在清單裡
 * (申請時只能選管理者設定的會計科目;核銷時 ERP 的項目名稱可能不同,不檢查)。沒問題回 null。
 */
export function validateLines(lines: ExpenseLine[], opts: { allowed?: string[]; what?: string } = {}): string | null {
  const what = opts.what ?? "申請";
  if (lines.length === 0) return `請至少填一列${what}明細(會計科目與金額)`;
  if (lines.length > MAX_EXPENSE_LINES) return `明細最多 ${MAX_EXPENSE_LINES} 列`;
  for (const [i, l] of lines.entries()) {
    if (!l.subject) return `第 ${i + 1} 列還沒有選會計科目`;
    if (!Number.isInteger(l.amount) || l.amount <= 0) return `第 ${i + 1} 列(${l.subject})的金額要是大於 0 的整數(台幣,元)`;
    if (opts.allowed && !opts.allowed.includes(l.subject)) return `第 ${i + 1} 列的會計科目「${l.subject}」不在清單裡,請重新選擇`;
  }
  return null;
}

export type ExpenseDraftInput = {
  type: ExpenseRequestType;
  boardId: string;
  groupId: string | null;
  itemId: string | null;
  title: string;
  purpose: string;
  /** 預估明細;amount 就是它們的加總(存檔時由加總覆蓋)。 */
  lines: ExpenseLine[];
  amount: number;
  startDate: string | null;
  endDate: string | null;
  costDate: string;
  destination: string | null;
  vendor: string | null;
  /** 從專案管理系統 NRE 報價單帶來的那一列報價 id(只有新增時有意義)。 */
  nreLineId?: string | null;
  /** 費用算在專案的哪個預算階段(BudgetPhase id);沒選就不歸到特定階段。 */
  phaseId?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 檢查申請內容(存草稿與送審都先過這關),回傳錯誤訊息;沒問題回 null。 */
export function validateExpenseInput(input: ExpenseDraftInput): string | null {
  if (!EXPENSE_TYPES.includes(input.type)) return "不認得的申請類型";
  if (!input.boardId) return "請選擇專案";
  if (!input.title.trim()) return "請填寫申請名稱";
  if (input.title.trim().length > 200) return "申請名稱太長了(上限 200 字)";
  if (input.purpose.length > 4000) return "事由太長了(上限 4000 字)";
  if (!Number.isInteger(input.amount) || input.amount <= 0) return "申請金額要是大於 0 的整數(台幣,元)";
  if (input.amount > 1_000_000_000) return "申請金額太大了";
  if (!ISO_DATE.test(input.costDate)) return "請填寫費用產生的日期";
  for (const d of [input.startDate, input.endDate]) {
    if (d && !ISO_DATE.test(d)) return "日期格式不正確";
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) return "結束日期不能早於開始日期";
  if (input.type === "TRAVEL" && (!input.startDate || !input.endDate)) return "出差申請要填寫出差的開始與結束日期";
  return null;
}

/** actualAmount 是 lines 的加總(核銷時由加總覆蓋)。 */
/** 核銷的實際金額比核准的預估高,要老闆再次同意(沒超過、或比預估少,不用)。 */
export const needsReapproval = (approvedAmount: number, actualAmount: number): boolean => actualAmount > approvedAmount;

/**
 * 核銷超過預估時,誰來再次同意:這張申請最後一關的簽核人(預設流程是總經理);最後一關只有申請人自己、或這張沒有簽核關卡,
 * 就用預設流程裡指定的總經理。申請人不簽自己的核銷。都沒有人就回空陣列(沒有別人能簽,核銷直接成立)。
 */
export function pickSettlementApprovers(args: { lastStepApproverIds: string[]; fallbackIds: string[]; applicantId: string | null }): string[] {
  const others = (ids: string[]) => [...new Set(ids)].filter((id) => id !== args.applicantId);
  const fromLast = others(args.lastStepApproverIds);
  return fromLast.length > 0 ? fromLast : others(args.fallbackIds);
}

export type SettlementInput = { actualAmount: number; actualDate: string; note: string; lines: ExpenseLine[] };

/**
 * 核銷內容的檢查:實際金額是大於 0 的整數、日期對、實際比核准的多就要說明原因
 * (核准的是那個數字,超過的部分沒有人簽過,至少要有個交代)。沒問題回 null。
 */
export function validateSettlement(approvedAmount: number, input: SettlementInput): string | null {
  const badLines = validateLines(input.lines, { what: "實際" });
  if (badLines) return badLines;
  if (!Number.isInteger(input.actualAmount) || input.actualAmount <= 0) return "實際金額要是大於 0 的整數(台幣,元)";
  if (input.actualAmount > 1_000_000_000) return "實際金額太大了";
  if (!ISO_DATE.test(input.actualDate)) return "請填寫實際發生的日期";
  if (input.note.length > 4000) return "說明太長了(上限 4000 字)";
  if (input.actualAmount > approvedAmount && !input.note.trim()) {
    return `實際金額(${input.actualAmount.toLocaleString("zh-TW")} 元)比核准的(${approvedAmount.toLocaleString("zh-TW")} 元)多,請在說明寫明原因`;
  }
  return null;
}
