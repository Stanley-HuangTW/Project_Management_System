/**
 * 費用申請系統的規則。純函式,不碰資料庫:申請類型、簽核關卡的組法、誰現在能簽。
 *
 * 簽核是「依序」的:一關簽完才輪到下一關,任何一關退回整張就退回。每一種申請要簽哪些關、順序,可以在
 * 費用申請系統的設定頁調整;總經理那一關只有申請金額超過門檻(預設 3000 元)才要簽,門檻也可以調。
 */
import type { CostCategory } from "@prisma/client";

export type ExpenseRequestType = "TRAVEL" | "PURCHASE" | "TOOLING" | "ID_DESIGN";
export type ExpenseStepKind = "PM" | "PL" | "SUPERVISOR" | "GM";
export type ExpenseRequestStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELED" | "SETTLING" | "SETTLED";

export const EXPENSE_TYPES: ExpenseRequestType[] = ["TRAVEL", "PURCHASE", "TOOLING", "ID_DESIGN"];
export const EXPENSE_TYPE_LABELS: Record<ExpenseRequestType, string> = {
  TRAVEL: "出差申請",
  PURCHASE: "採購申請",
  TOOLING: "模具申請",
  ID_DESIGN: "ID 設計申請",
};

/** 申請類型入帳的費用類別(跟專案管理系統預算頁的類別一致)。 */
export const EXPENSE_TYPE_CATEGORY: Record<ExpenseRequestType, CostCategory> = {
  TRAVEL: "TRAVEL",
  PURCHASE: "MATERIAL",
  TOOLING: "TOOLING",
  ID_DESIGN: "OUTSOURCING",
};

export const EXPENSE_STEP_KINDS: ExpenseStepKind[] = ["PM", "PL", "SUPERVISOR", "GM"];
export const EXPENSE_STEP_LABELS: Record<ExpenseStepKind, string> = {
  PM: "Project Manager(PMD)",
  PL: "Project Leader(Team Leader)",
  SUPERVISOR: "直屬主管",
  GM: "總經理",
};
/** 進度條與簽核紀錄上的短稱。 */
export const EXPENSE_STEP_SHORT: Record<ExpenseStepKind, string> = { PM: "PM", PL: "PL", SUPERVISOR: "直屬主管", GM: "總經理" };

export const EXPENSE_STATUS_LABELS: Record<ExpenseRequestStatus, string> = {
  DRAFT: "草稿",
  PENDING: "簽核中",
  APPROVED: "已核准",
  REJECTED: "已退回",
  CANCELED: "已撤回",
  SETTLING: "核銷中",
  SETTLED: "已核銷",
};

export const DEFAULT_GM_THRESHOLD = 3000;
export const DEFAULT_STEPS: ExpenseStepKind[] = ["PM", "PL", "SUPERVISOR", "GM"];

export type ExpenseTypeSetting = { steps: ExpenseStepKind[]; gmThreshold: number };

/** 沒有設定的類型就用預設:PM → PL → 直屬主管 → 總經理、門檻 3000。 */
export function defaultTypeSetting(): ExpenseTypeSetting {
  return { steps: [...DEFAULT_STEPS], gmThreshold: DEFAULT_GM_THRESHOLD };
}

/** 整理設定頁送來的關卡:只留認得的、不重複,保持順序。 */
export function normalizeSteps(input: unknown): ExpenseStepKind[] {
  if (!Array.isArray(input)) return [];
  const out: ExpenseStepKind[] = [];
  for (const k of input) {
    if (EXPENSE_STEP_KINDS.includes(k as ExpenseStepKind) && !out.includes(k as ExpenseStepKind)) out.push(k as ExpenseStepKind);
  }
  return out;
}

export function formatExpenseNumber(n: number): string {
  return `EX-${String(n).padStart(4, "0")}`;
}

/** 每一關誰能簽(用 userId)。PM / PL 是這個專案的角色持有人,SUPERVISOR 是申請人的直屬主管,GM 是設定的總經理。 */
export type StepHolders = Record<ExpenseStepKind, string[]>;

export type PlannedStep = { order: number; kind: ExpenseStepKind; approverIds: string[] };

export type StepPlan = {
  steps: PlannedStep[];
  /** 送不出去的原因(專案沒設 PMD、沒指定總經理…)。有就不能送審,不然會讓申請繞過那一關。 */
  problems: string[];
  /** 略過的關卡與原因(申請人自己就是那一關、金額沒超過門檻…),給畫面說明用。 */
  skipped: { kind: ExpenseStepKind; reason: string }[];
};

/**
 * 依設定組出這張申請單要簽的關卡。
 * - 總經理:金額沒超過門檻就略過;超過了但沒指定總經理,送不出去。
 * - PM / PL:專案沒有人擔任這個角色,送不出去;只有申請人自己,略過(自己不簽自己)。
 * - 直屬主管:申請人沒有主管(例如最上層)就略過。
 * - 這一關的人已經是前面某一關唯一的簽核人,略過(同一個人又是 PM 又是 PL,不用簽兩次)。
 * 全部略過 = 不需要簽核,送出就核准。
 */
export function planSteps(args: {
  setting: ExpenseTypeSetting;
  amount: number;
  applicantId: string;
  holders: StepHolders;
}): StepPlan {
  const { setting, amount, applicantId, holders } = args;
  const steps: PlannedStep[] = [];
  const problems: string[] = [];
  const skipped: StepPlan["skipped"] = [];
  const soloApprovers = new Set<string>();

  for (const kind of setting.steps) {
    if (kind === "GM" && amount <= setting.gmThreshold) {
      skipped.push({ kind, reason: `金額 ${amount} 元沒有超過 ${setting.gmThreshold} 元,不用總經理簽核` });
      continue;
    }
    const raw = [...new Set(holders[kind])];
    if (raw.length === 0) {
      if (kind === "SUPERVISOR") {
        skipped.push({ kind, reason: "申請人沒有直屬主管" });
      } else if (kind === "GM") {
        problems.push("還沒有指定總經理,請管理者到「簽核設定」指定");
      } else {
        problems.push(`這個專案還沒有設定 ${kind === "PM" ? "Project Manager(PMD)" : "Project Leader(Team Leader)"},請到專案管理系統的「分組角色設定」指定`);
      }
      continue;
    }
    const candidates = raw.filter((id) => id !== applicantId);
    if (candidates.length === 0) {
      skipped.push({ kind, reason: "申請人自己就是這一關,不簽自己的申請" });
      continue;
    }
    if (candidates.length === 1 && soloApprovers.has(candidates[0])) {
      skipped.push({ kind, reason: "這一關的簽核人已經在前面簽過" });
      continue;
    }
    if (candidates.length === 1) soloApprovers.add(candidates[0]);
    steps.push({ order: steps.length + 1, kind, approverIds: candidates });
  }
  return { steps, problems, skipped };
}

export type StepState = { order: number; kind: ExpenseStepKind; approverIds: string[]; decision: "APPROVED" | "REJECTED" | null };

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
      const name = EXPENSE_STEP_SHORT[s.kind];
      if (s.decision === "APPROVED") return `${name} 已簽`;
      if (s.decision === "REJECTED") return `${name} 退回`;
      return cur?.order === s.order ? `${name} 簽核中` : `${name} 待簽`;
    })
    .join(" → ");
}

export type ExpenseDraftInput = {
  type: ExpenseRequestType;
  boardId: string;
  groupId: string | null;
  itemId: string | null;
  title: string;
  purpose: string;
  amount: number;
  startDate: string | null;
  endDate: string | null;
  costDate: string;
  destination: string | null;
  vendor: string | null;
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

export type SettlementInput = { actualAmount: number; actualDate: string; note: string };

/**
 * 核銷內容的檢查:實際金額是大於 0 的整數、日期對、實際比核准的多就要說明原因
 * (核准的是那個數字,超過的部分沒有人簽過,至少要有個交代)。沒問題回 null。
 */
export function validateSettlement(approvedAmount: number, input: SettlementInput): string | null {
  if (!Number.isInteger(input.actualAmount) || input.actualAmount <= 0) return "實際金額要是大於 0 的整數(台幣,元)";
  if (input.actualAmount > 1_000_000_000) return "實際金額太大了";
  if (!ISO_DATE.test(input.actualDate)) return "請填寫實際發生的日期";
  if (input.note.length > 4000) return "說明太長了(上限 4000 字)";
  if (input.actualAmount > approvedAmount && !input.note.trim()) {
    return `實際金額(${input.actualAmount.toLocaleString("zh-TW")} 元)比核准的(${approvedAmount.toLocaleString("zh-TW")} 元)多,請在說明寫明原因`;
  }
  return null;
}
