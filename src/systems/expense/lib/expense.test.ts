import { describe, expect, it } from "vitest";
import {
  DEFAULT_SUBJECTS,
  EXPENSE_CATEGORY_INFO,
  EXPENSE_TYPES,
  EXPENSE_TYPE_CATEGORY,
  EXPENSE_TYPE_LABELS,
  NRE_SUBJECT_HINT,
  NRE_TO_EXPENSE_TYPE,
  canActAsApprover,
  canSignNow,
  withoutNreMoney,
  currentStep,
  needsReapproval,
  pickSettlementApprovers,
  defaultStepDefs,
  describeLines,
  formatExpenseNumber,
  legacyStepDefs,
  normalizeLines,
  normalizeStepDefs,
  normalizeSubjects,
  defaultSubjectDefs,
  subjectKeys,
  resolveRequestCategory,
  planSteps,
  progressText,
  stepDefLabel,
  stepDisplayLabel,
  splitSubject,
  joinSubject,
  sumLines,
  validateExpenseInput,
  validateLines,
  validateSettlement,
  type ExpenseDraftInput,
  type ResolvedStep,
  type StepDef,
  type StepState,
} from "./expense";

/** 解析好的一關:holders 是這一關誰能簽。 */
const step = (def: StepDef, holders: string[], label?: string): ResolvedStep => ({ def, label: label ?? stepDefLabel(def, { orgName: "研發處", userName: "王總" }), holders });
const PMD = (holders = ["pm"]) => step({ kind: "ROLE", role: "PMD" }, holders);
const TL = (holders = ["pl"]) => step({ kind: "ROLE", role: "TEAM_LEADER" }, holders);
const BOSS = (holders = ["boss"]) => step({ kind: "SUPERVISOR", level: 1 }, holders);
const GM = (holders = ["gm"], over: number | null = 3000) => step({ kind: "USER", userId: "gm", label: "總經理", amountOver: over }, holders);
const plan = (amount: number, steps: ResolvedStep[], applicantId = "me") => planSteps({ steps, amount, applicantId });
const kinds = (p: ReturnType<typeof plan>) => p.steps.map((s) => s.label);
const standard = () => [PMD(), TL(), BOSS(), GM()];

describe("planSteps", () => {
  it("依序 PMD → Project Leader → 直屬主管 → 總經理;超過 3000 才有總經理", () => {
    expect(kinds(plan(5000, standard()))).toEqual(["PMD", "Project Leader", "直屬主管", "總經理"]);
    expect(kinds(plan(3001, standard()))).toContain("總經理");
    const low = plan(3000, standard());
    expect(kinds(low)).toEqual(["PMD", "Project Leader", "直屬主管"]);
    expect(low.skipped[0].label).toBe("總經理");
  });

  it("門檻是每一關自己的設定:總經理設 10000,5000 元不用;別的關也能設「超過才簽」", () => {
    expect(kinds(plan(5000, [PMD(), GM(["gm"], 10000)]))).toEqual(["PMD"]);
    expect(kinds(plan(10001, [PMD(), GM(["gm"], 10000)]))).toEqual(["PMD", "總經理"]);
    const dm = step({ kind: "ROLE", role: "SW_DM", amountOver: 1000 }, ["dm"]);
    expect(kinds(plan(1000, [dm, PMD()]))).toEqual(["PMD"]);
    expect(kinds(plan(1001, [dm, PMD()]))).toEqual(["SW DM", "PMD"]);
  });

  it("沒設門檻(amountOver 為 null)就是一律要簽", () => {
    expect(kinds(plan(1, [GM(["gm"], null)]))).toEqual(["總經理"]);
  });

  it("每一種可以設不同的關卡與順序,也可以用任何專案角色", () => {
    const steps = [BOSS(), step({ kind: "ROLE", role: "QA" }, ["qa"]), PMD()];
    expect(kinds(plan(99999, steps))).toEqual(["直屬主管", "QA DM", "PMD"]);
  });

  it("組織單位:由那個單位的主管(與可代簽的副主管)簽,名稱自動叫「○○主管」", () => {
    const org = step({ kind: "ORG_UNIT", orgNodeId: "n1" }, ["head", "deputy"]);
    const p = plan(100, [org]);
    expect(p.steps[0]).toMatchObject({ kind: "ORG_UNIT", label: "研發處主管", approverIds: ["head", "deputy"] });
  });

  it("關卡編號從 1 連續排,略過的不留空號", () => {
    const r = plan(100, [PMD(["me"]), TL(), BOSS()]);
    expect(r.steps.map((s) => [s.order, s.label])).toEqual([[1, "Project Leader"], [2, "直屬主管"]]);
  });

  it("專案沒人擔任角色、單位沒有主管、沒指定人員:送不出去,並說明是哪一關", () => {
    expect(plan(100, [PMD([])]).problems.join()).toContain("PMD");
    expect(plan(100, [step({ kind: "ORG_UNIT", orgNodeId: "n1" }, [])]).problems.join()).toContain("研發處主管");
    expect(plan(5000, [GM([])]).problems.join()).toContain("總經理");
    // 但金額沒超過門檻、本來就不用簽的關,沒設定也沒關係
    expect(plan(100, [PMD(), GM([])]).problems).toEqual([]);
  });

  it("申請人沒有那一階主管:略過,不是錯誤", () => {
    const r = plan(100, [PMD(), BOSS([])]);
    expect(r.problems).toEqual([]);
    expect(kinds(r)).toEqual(["PMD"]);
  });

  it("申請人自己就是那一關:略過,不簽自己;有別人在就留下別人", () => {
    expect(kinds(plan(5000, [PMD(), GM(["me"])]))).toEqual(["PMD"]);
    const r = plan(100, [PMD(["me", "pm2"])]);
    expect(r.steps[0].approverIds).toEqual(["pm2"]);
  });

  it("同一個人又是 PMD 又是 Project Leader:只簽一次", () => {
    const r = plan(100, [PMD(["x"]), TL(["x"]), BOSS()]);
    expect(kinds(r)).toEqual(["PMD", "直屬主管"]);
    expect(r.skipped.some((s) => s.label === "Project Leader")).toBe(true);
  });

  it("全部略過 = 不需要簽核", () => {
    const r = plan(100, [PMD(["me"]), TL(["me"]), BOSS([])]);
    expect(r.steps).toEqual([]);
    expect(r.problems).toEqual([]);
  });
});

describe("關卡設定", () => {
  it("名稱:自己取的優先,沒有就依內容自動取", () => {
    expect(stepDefLabel({ kind: "ROLE", role: "PMD" })).toBe("PMD");
    expect(stepDefLabel({ kind: "ROLE", role: "PMD", label: "專案經理" })).toBe("專案經理");
    expect(stepDefLabel({ kind: "ORG_UNIT", orgNodeId: "n" }, { orgName: "品保部" })).toBe("品保部主管");
    expect(stepDefLabel({ kind: "ORG_UNIT", orgNodeId: "n" }, { orgName: null })).toBe("(已刪除的單位)主管");
    expect(stepDefLabel({ kind: "SUPERVISOR", level: 1 })).toBe("直屬主管");
    expect(stepDefLabel({ kind: "SUPERVISOR", level: 2 })).toBe("二階主管");
    expect(stepDefLabel({ kind: "USER", userId: "u" }, { userName: "李四" })).toBe("李四");
  });

  it("預設是 PMD → Project Leader → 研發處主管 → 總經理(每關都簽、沒有金額門檻)", () => {
    const d = defaultStepDefs("g1", "rd1");
    expect(d.map((s) => s.kind)).toEqual(["ROLE", "ROLE", "ORG_UNIT", "USER"]);
    expect(d[2]).toMatchObject({ orgNodeId: "rd1", label: "研發處主管" });
    expect(d[3]).toMatchObject({ userId: "g1", label: "總經理" });
    expect(d.every((s) => s.amountOver === undefined)).toBe(true);
    expect((defaultStepDefs(null)[3] as { userId: string }).userId).toBe("");
    expect((defaultStepDefs(null)[2] as { orgNodeId: string }).orgNodeId).toBe("");
  });

  it("I01–I05 五類各有名稱、預算類別與會計科目;I06 人力費用只列出不能申請", () => {
    expect(EXPENSE_TYPES).toEqual(["PROTO", "EQUIPMENT", "TOOLING", "THIRD_PARTY", "TRAVEL"]);
    expect(EXPENSE_TYPE_LABELS.PROTO).toBe("I01 樣機製作 (Proto Plan)");
    expect(EXPENSE_TYPE_LABELS.TRAVEL).toBe("I05 出差費用 (Travel Expenses)");
    expect(EXPENSE_CATEGORY_INFO.MANPOWER.code).toBe("I06");
    expect(EXPENSE_TYPES.map((t) => EXPENSE_TYPE_CATEGORY[t])).toEqual(["MATERIAL", "OTHER", "TOOLING", "OUTSOURCING", "TRAVEL"]);
    for (const t of EXPENSE_TYPES) expect(DEFAULT_SUBJECTS[t].length).toBeGreaterThan(0);
  });

  it("舊版固定關卡換成新設定:PM → PMD、PL → Project Leader、GM → 總經理(門檻照舊)", () => {
    const d = legacyStepDefs(["PL", "PM", "SUPERVISOR", "GM"], 8000, "g1");
    expect(d).toEqual([
      { kind: "ROLE", role: "TEAM_LEADER" },
      { kind: "ROLE", role: "PMD" },
      { kind: "SUPERVISOR", level: 1 },
      { kind: "USER", userId: "g1", label: "總經理", amountOver: 8000 },
    ]);
    expect(legacyStepDefs([], 3000, null)).toEqual([]);
  });

  it("整理設定:認不得的關丟掉、欄位補齊、門檻只收 0 以上的整數", () => {
    const d = normalizeStepDefs([
      { kind: "ROLE", role: "PMD", amountOver: 500 },
      { kind: "ROLE", role: "BOSS" },
      { kind: "ORG_UNIT", orgNodeId: "n1", label: "  品保  " },
      { kind: "ORG_UNIT" },
      { kind: "SUPERVISOR", level: 9 },
      { kind: "SUPERVISOR", level: 2, amountOver: -5 },
      { kind: "USER", userId: "u1", amountOver: 1.5 },
      "garbage",
      null,
    ]);
    expect(d).toEqual([
      { kind: "ROLE", role: "PMD", label: undefined, amountOver: 500 },
      { kind: "ORG_UNIT", orgNodeId: "n1", label: "品保", amountOver: null },
      { kind: "SUPERVISOR", level: 1, label: undefined, amountOver: null },
      { kind: "SUPERVISOR", level: 2, label: undefined, amountOver: null },
      { kind: "USER", userId: "u1", label: undefined, amountOver: null },
    ]);
    expect(normalizeStepDefs("nope")).toEqual([]);
  });

  it("舊申請沒有存關卡名稱:用舊版固定關卡的稱呼;新的用存的名稱", () => {
    expect(stepDisplayLabel({ kind: "PM", label: "" })).toBe("Project Manager(PMD)");
    expect(stepDisplayLabel({ kind: "GM", label: null })).toBe("總經理");
    expect(stepDisplayLabel({ kind: "ORG_UNIT", label: "研發處主管" })).toBe("研發處主管");
  });
});

describe("簽核進度", () => {
  const s = (order: number, kind: StepState["kind"], decision: StepState["decision"], who = [kind.toLowerCase()]): StepState => ({ order, kind, approverIds: who, decision });
  const steps = [s(1, "PM", "APPROVED"), s(2, "PL", null), s(3, "SUPERVISOR", null)];

  it("輪到第一個還沒有結果的那一關;有人退回就沒有", () => {
    expect(currentStep(steps)?.kind).toBe("PL");
    expect(currentStep([s(1, "PM", "REJECTED"), s(2, "PL", null)])).toBeNull();
    expect(currentStep([s(1, "PM", "APPROVED")])).toBeNull();
  });

  it("只有輪到的那一關的簽核人現在能簽;後面的關不能搶先", () => {
    const as = (userId: string) => ({ userId, isAdmin: false, suspended: new Set<string>() });
    expect(canSignNow(steps, "PENDING", as("pl"), "applicant")).toBe(true);
    expect(canSignNow(steps, "PENDING", as("supervisor"), "applicant")).toBe(false);
    expect(canSignNow(steps, "PENDING", as("pm"), "applicant")).toBe(false);
    expect(canSignNow(steps, "APPROVED", as("pl"), "applicant")).toBe(false);
  });

  it("輪到的簽核人帳號全部停用:管理者代簽;申請人與一般人不行;還有人能簽時管理者不能代", () => {
    const suspended = new Set(["pl"]);
    const admin = { userId: "root", isAdmin: true, suspended };
    expect(canSignNow(steps, "PENDING", admin, "applicant")).toBe(true);
    expect(canSignNow(steps, "PENDING", admin, "root")).toBe(false);
    expect(canSignNow(steps, "PENDING", { ...admin, isAdmin: false }, "applicant")).toBe(false);
    expect(canSignNow(steps, "PENDING", { ...admin, suspended: new Set<string>() }, "applicant")).toBe(false);
    expect(canActAsApprover(["pl", "other"], admin, "applicant")).toBe(false);
    expect(canActAsApprover([], admin, "applicant")).toBe(false);
  });

  it("進度文字", () => {
    expect(progressText(steps, "PENDING")).toBe("PM 已簽 → PL 簽核中 → 直屬主管 待簽");
    expect(progressText([], "APPROVED")).toBe("不需要簽核");
  });
});

describe("單號", () => {
  it("單號補零", () => {
    expect(formatExpenseNumber(7)).toBe("EX-0007");
    expect(formatExpenseNumber(12345)).toBe("EX-12345");
  });
});

describe("validateExpenseInput", () => {
  const base: ExpenseDraftInput = {
    type: "PROTO",
    boardId: "b",
    groupId: null,
    itemId: null,
    title: "買線材",
    purpose: "",
    lines: [{ subject: "材料", amount: 1200 }],
    amount: 1200,
    startDate: null,
    endDate: null,
    costDate: "2026-12-10",
    destination: null,
    vendor: null,
  };
  it("正常的內容沒有錯誤", () => {
    expect(validateExpenseInput(base)).toBeNull();
  });
  it("名稱、金額、日期都要對", () => {
    expect(validateExpenseInput({ ...base, title: " " })).toContain("名稱");
    expect(validateExpenseInput({ ...base, amount: 0 })).toContain("金額");
    expect(validateExpenseInput({ ...base, amount: 10.5 })).toContain("金額");
    expect(validateExpenseInput({ ...base, costDate: "12/10" })).toContain("日期");
  });
  it("出差要填起訖日期、結束不能早於開始", () => {
    expect(validateExpenseInput({ ...base, type: "TRAVEL" })).toContain("出差");
    expect(validateExpenseInput({ ...base, type: "TRAVEL", startDate: "2026-12-10", endDate: "2026-12-09" })).toContain("結束");
    expect(validateExpenseInput({ ...base, type: "TRAVEL", startDate: "2026-12-10", endDate: "2026-12-12" })).toBeNull();
  });
});

describe("validateSettlement", () => {
  const ok = { actualAmount: 4800, actualDate: "2026-12-12", note: "", lines: [{ subject: "交通", amount: 4800 }] };
  it("實際金額不超過核准的,不用說明", () => {
    expect(validateSettlement(5000, ok)).toBeNull();
    expect(validateSettlement(5000, { ...ok, actualAmount: 5000 })).toBeNull();
  });
  it("超過核准的要寫原因", () => {
    expect(validateSettlement(5000, { ...ok, actualAmount: 5200 })).toContain("說明");
    expect(validateSettlement(5000, { ...ok, actualAmount: 5200, note: "匯率變動" })).toBeNull();
  });
  it("實際明細要填、每列有科目與金額", () => {
    expect(validateSettlement(5000, { ...ok, lines: [] })).toContain("明細");
    expect(validateSettlement(5000, { ...ok, lines: [{ subject: "", amount: 100 }] })).toContain("會計科目");
  });
  it("金額與日期要對", () => {
    expect(validateSettlement(5000, { ...ok, actualAmount: 0 })).toContain("實際金額");
    expect(validateSettlement(5000, { ...ok, actualAmount: 10.5 })).toContain("實際金額");
    expect(validateSettlement(5000, { ...ok, actualDate: "12/12" })).toContain("日期");
  });
});

describe("核銷超過預估要再次同意", () => {
  it("只有實際比核准的高才要", () => {
    expect(needsReapproval(5000, 5001)).toBe(true);
    expect(needsReapproval(5000, 5000)).toBe(false);
    expect(needsReapproval(5000, 4000)).toBe(false);
  });
  it("再次同意的人 = 最後一關的簽核人(不含申請人)", () => {
    expect(pickSettlementApprovers({ lastStepApproverIds: ["gm", "gm2"], fallbackIds: ["x"], applicantId: "me" })).toEqual(["gm", "gm2"]);
    expect(pickSettlementApprovers({ lastStepApproverIds: ["me", "gm"], fallbackIds: [], applicantId: "me" })).toEqual(["gm"]);
  });
  it("最後一關只有申請人、或沒有關卡:用預設流程指定的總經理;都沒有就空(直接成立)", () => {
    expect(pickSettlementApprovers({ lastStepApproverIds: ["me"], fallbackIds: ["gm"], applicantId: "me" })).toEqual(["gm"]);
    expect(pickSettlementApprovers({ lastStepApproverIds: [], fallbackIds: ["gm"], applicantId: "me" })).toEqual(["gm"]);
    expect(pickSettlementApprovers({ lastStepApproverIds: [], fallbackIds: ["me"], applicantId: "me" })).toEqual([]);
  });
});

describe("NRE 報價單 → 費用申請", () => {
  it("打樣 → A、模具 → C、委託開發與認證 → D、研發人力(F)不能申請", () => {
    expect(NRE_TO_EXPENSE_TYPE.PROTOTYPE).toBe("PROTO");
    expect(NRE_TO_EXPENSE_TYPE.TOOLING).toBe("TOOLING");
    expect(NRE_TO_EXPENSE_TYPE.COMMISSIONED).toBe("THIRD_PARTY");
    expect(NRE_TO_EXPENSE_TYPE.CERTIFICATION).toBe("THIRD_PARTY");
    expect(NRE_TO_EXPENSE_TYPE.LABOUR).toBeNull();
  });
  it("預選的會計科目都在對應類別的預設清單裡", () => {
    for (const [cat, subject] of Object.entries(NRE_SUBJECT_HINT)) {
      const type = NRE_TO_EXPENSE_TYPE[cat];
      expect(type && DEFAULT_SUBJECTS[type]).toContain(subject);
    }
  });
});

describe("申請記進預算的類別", () => {
  const defs = defaultSubjectDefs("THIRD_PARTY");
  it("D 的委外認證費用記驗證與認證,委外設計記委外", () => {
    expect(resolveRequestCategory("THIRD_PARTY", ["委外認證費用"], defs)).toEqual({ category: "CERTIFICATION" });
    expect(resolveRequestCategory("THIRD_PARTY", ["6390-01 勞務費(申報扣繳)"], defs)).toEqual({ category: "OUTSOURCING" });
  });
  it("同一張混了兩個預算類別要擋下,請分成兩張", () => {
    const r = resolveRequestCategory("THIRD_PARTY", ["委外認證費用", "6390-01 勞務費(申報扣繳)"], defs);
    expect("error" in r && r.error).toContain("分成兩張");
  });
  it("沒有指定預算類別的科目用申請類別的預設;不在清單裡的科目也一樣", () => {
    expect(resolveRequestCategory("TRAVEL", ["6313-01 國外旅費-交通費", "ERP 的項目"], defaultSubjectDefs("TRAVEL"))).toEqual({ category: "TRAVEL" });
    expect(resolveRequestCategory("PROTO", [], defaultSubjectDefs("PROTO"))).toEqual({ category: "MATERIAL" });
  });
  it("設定頁指定的預算類別優先", () => {
    expect(resolveRequestCategory("EQUIPMENT", ["測試設備"], [{ code: "", name: "測試設備", note: "", category: "TOOLING" }])).toEqual({ category: "TOOLING" });
    expect(normalizeSubjects([{ code: "1", name: "x", category: "TRAVEL" }, { code: "2", name: "y", category: "LABOUR" }]).map((d) => d.category)).toEqual(["TRAVEL", undefined]);
  });
});

describe("會計代碼與科目名稱", () => {
  it("拆開:有代碼的拆成代碼 + 名稱,沒有代碼的代碼是空的", () => {
    expect(splitSubject("6360 材料費")).toEqual({ code: "6360", name: "材料費" });
    expect(splitSubject("6313-02 國外旅費-住宿費")).toEqual({ code: "6313-02", name: "國外旅費-住宿費" });
    expect(splitSubject("委外認證費用")).toEqual({ code: "", name: "委外認證費用" });
    expect(splitSubject("6320")).toEqual({ code: "6320", name: "" });
  });
  it("合起來:代碼在前;跟拆開互為反向", () => {
    expect(joinSubject(" 6360 ", " 材料費 ")).toBe("6360 材料費");
    expect(joinSubject("", "委外認證費用")).toBe("委外認證費用");
    expect(joinSubject("6320", "")).toBe("6320");
    for (const s of ["6390-01 勞務費(申報扣繳)", "委外認證費用"]) expect(joinSubject(splitSubject(s).code, splitSubject(s).name)).toBe(s);
  });
});

describe("會計科目與明細", () => {
  it("科目清單去空白、去重複、不是陣列就空", () => {
    expect(normalizeSubjects([" 交通 ", "住宿", "交通", "", 5])).toEqual([
      { code: "", name: "交通", note: "" },
      { code: "", name: "住宿", note: "" },
    ]);
    expect(normalizeSubjects(null)).toEqual([]);
  });
  it("科目:舊的字串存法與新的物件(代碼、名稱、備註)都讀得進來,key 是「代碼 名稱」", () => {
    const defs = normalizeSubjects(["6360 材料費", { code: " 6326 ", name: "雜項購置", note: " 耐用 2 年以上 " }, { code: "6326", name: "雜項購置", note: "重複" }, { code: "", name: "", note: "空的" }]);
    expect(defs).toEqual([
      { code: "6360", name: "材料費", note: "" },
      { code: "6326", name: "雜項購置", note: "耐用 2 年以上" },
    ]);
    expect(subjectKeys(defs)).toEqual(["6360 材料費", "6326 雜項購置"]);
  });
  it("預設科目有備註,key 跟 DEFAULT_SUBJECTS 一樣", () => {
    const defs = defaultSubjectDefs("PROTO");
    expect(subjectKeys(defs)).toEqual(DEFAULT_SUBJECTS.PROTO);
    expect(defs.find((d) => d.code === "6360")?.note).toContain("2 年");
  });
  it("明細:格式不對的丟掉、金額取整數、可加總", () => {
    const lines = normalizeLines([{ subject: " 交通 ", amount: 1000.4, note: " 高鐵 " }, { subject: "住宿", amount: 2000 }, { amount: 5 }, "x"]);
    expect(lines).toEqual([{ subject: "交通", amount: 1000, note: "高鐵" }, { subject: "住宿", amount: 2000 }]);
    expect(sumLines(lines)).toBe(3000);
  });
  it("驗證:至少一列、有科目、金額是正整數、申請時科目要在清單裡", () => {
    expect(validateLines([])).toContain("至少");
    expect(validateLines([{ subject: "", amount: 100 }])).toContain("會計科目");
    expect(validateLines([{ subject: "交通", amount: 0 }])).toContain("金額");
    expect(validateLines([{ subject: "交通", amount: 10.5 }])).toContain("金額");
    expect(validateLines([{ subject: "交通", amount: 100 }], { allowed: ["住宿"] })).toContain("不在清單");
    expect(validateLines([{ subject: "交通", amount: 100 }], { allowed: ["交通"] })).toBeNull();
    expect(validateLines([{ subject: "其他", amount: 100 }])).toBeNull();
  });
  it("說明文字:同科目合併", () => {
    expect(describeLines([{ subject: "交通", amount: 1000 }, { subject: "住宿", amount: 2000 }, { subject: "交通", amount: 500 }])).toBe("交通 1,500、住宿 2,000");
  });
});

describe("NRE 項目給看不到預算金額的人", () => {
  it("金額歸 0,廠商與估算基礎拿掉,名稱、科目、子項留著", () => {
    const out = withoutNreMoney({ title: "PCB 打樣", purpose: "3 片 × 3 萬", vendor: "甲廠", lines: [{ subject: "6360 材料費", amount: 90000, note: "PCB 製作" }] });
    expect(out).toEqual({ title: "PCB 打樣", purpose: "", vendor: "", lines: [{ subject: "6360 材料費", amount: 0, note: "PCB 製作" }] });
  });
});
