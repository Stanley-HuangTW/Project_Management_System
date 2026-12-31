import { normalizeContext, elementSummary, type FeedbackContext } from "./feedbackContext";
import { formatFileSize } from "./bomFiles";

/**
 * 使用者問題回報:送出的內容怎麼檢查、管理者頁的 CSV 怎麼排。純函式,不碰資料庫。
 */

export const FEEDBACK_MAX_LENGTH = 2000;
/** 一個人一天最多送幾則(擋手滑連按與灌水,不是限制正常使用)。 */
export const FEEDBACK_DAILY_LIMIT = 20;
/** 一則回報的附件上限。總量要小於上傳請求的上限(next.config.ts 的 100 MB)。 */
export const FEEDBACK_MAX_FILES = 5;
export const FEEDBACK_MAX_FILE_SIZE = 20 * 1024 * 1024;
export const FEEDBACK_MAX_TOTAL_SIZE = 50 * 1024 * 1024;

/** 附件合不合規定;null = 可以。畫面與伺服器共用。 */
export function checkFeedbackFiles(files: { name: string; size: number }[]): string | null {
  if (files.length > FEEDBACK_MAX_FILES) return `最多附加 ${FEEDBACK_MAX_FILES} 個檔案`;
  const empty = files.find((f) => f.size <= 0);
  if (empty) return `「${empty.name}」是空的檔案`;
  const big = files.find((f) => f.size > FEEDBACK_MAX_FILE_SIZE);
  if (big) return `「${big.name}」有 ${formatFileSize(big.size)},單一檔案上限 ${formatFileSize(FEEDBACK_MAX_FILE_SIZE)}`;
  if (files.reduce((sum, f) => sum + f.size, 0) > FEEDBACK_MAX_TOTAL_SIZE) return `附件合計超過 ${formatFileSize(FEEDBACK_MAX_TOTAL_SIZE)}`;
  return null;
}

/** 回報是從哪個系統送的。PM 專案管理系統、ISSUES ISSUE TRACKER、MATERIALS 物料採購系統、ENTRY 登入後的選系統頁 / 無權限頁。 */
export type FeedbackSystem = "PM" | "ISSUES" | "MATERIALS" | "ENTRY";

export const FEEDBACK_SYSTEM_LABELS: Record<FeedbackSystem, string> = {
  PM: "專案管理系統",
  ISSUES: "ISSUE TRACKER",
  MATERIALS: "物料採購系統",
  ENTRY: "登入 / 選系統",
};

/** 由送出時的網址判斷系統(伺服器自己判斷,不信畫面傳來的)。 */
export function feedbackSystemOf(path: string): FeedbackSystem {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  const under = (prefix: string) => p === prefix || p.startsWith(prefix + "/");
  if (under("/issues")) return "ISSUES";
  if (under("/materials")) return "MATERIALS";
  if (under("/select-system") || under("/no-access")) return "ENTRY";
  return "PM";
}

/** 資料庫裡的字串轉成已知的系統;不認得的當專案管理系統(舊資料沒有這個欄位時的預設)。 */
export function normalizeFeedbackSystem(value: unknown): FeedbackSystem {
  return value === "ISSUES" || value === "MATERIALS" || value === "ENTRY" ? value : "PM";
}

export type FeedbackInput = {
  message: string;
  /** 送出時的畫面網址(路徑與查詢字串)。 */
  path: string;
  pageLabel: string;
  /** 手冊錨點(ch-9、s-9-6);空字串 = 手冊首頁。 */
  manualAnchor: string;
  /** 用「選取元素」送出時附上的位置資訊(選到的元素、視窗大小…),見 feedbackContext.ts。 */
  context?: unknown;
};

export type NormalizedFeedback = Omit<FeedbackInput, "context"> & { context?: FeedbackContext };

const MAX_PATH = 500;
const MAX_LABEL = 60;
const ANCHOR_RE = /^(?:ch|s)-[a-z0-9-]{1,20}$/;

/**
 * 檢查使用者送來的回報。畫面帶來的網址、畫面名稱與錨點都不信任:網址一定是站內路徑,
 * 錨點只認手冊的寫法,其餘裁短——寫進資料庫、之後顯示在管理者頁面上的東西要先乾淨。
 */
export function normalizeFeedback(input: Partial<FeedbackInput>): { error: string } | { value: NormalizedFeedback } {
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message) return { error: "請先寫下你的問題或想說的話" };
  if (message.length > FEEDBACK_MAX_LENGTH) return { error: `內容太長了(上限 ${FEEDBACK_MAX_LENGTH} 字,現在 ${message.length} 字)` };

  const rawPath = typeof input.path === "string" ? input.path.trim() : "";
  // 只收站內的路徑:// 開頭是別的網站,不是站內。
  const path = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath.slice(0, MAX_PATH) : "/";
  const pageLabel = (typeof input.pageLabel === "string" ? input.pageLabel.trim() : "").slice(0, MAX_LABEL) || "(未知畫面)";
  const anchor = typeof input.manualAnchor === "string" ? input.manualAnchor.trim() : "";
  const context = normalizeContext(input.context);
  return { value: { message, path, pageLabel, manualAnchor: ANCHOR_RE.test(anchor) ? anchor : "", ...(context ? { context } : {}) } };
}

export type FeedbackCsvRow = {
  createdAt: string;
  userName: string;
  userEmail: string;
  system: FeedbackSystem;
  pageLabel: string;
  path: string;
  manualAnchor: string;
  message: string;
  status: "OPEN" | "RESOLVED";
  adminNote: string | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  /** 選取的元素(簡短名稱)與它的 selector;沒選元素是 null。 */
  context: FeedbackContext | null;
  attachments?: { fileName: string }[];
};

const csvCell = (value: string): string => `"${value.replace(/"/g, '""')}"`;

export const FEEDBACK_STATUS_LABELS = { OPEN: "未處理", RESOLVED: "已處理" } as const;

/** 回報清單轉成 CSV(逗號分隔,每格用雙引號包起來,內容裡的雙引號與換行都保留)。給 Excel 開要在前面加 BOM,由下載的那一端加。 */
export function feedbackCsv(rows: FeedbackCsvRow[]): string {
  const header = ["送出時間", "回報人", "Email", "系統", "畫面", "網址", "手冊章節", "內容", "狀態", "處理說明", "處理時間", "處理人", "選取的元素", "selector", "附件"];
  const lines = rows.map((r) =>
    [
      r.createdAt,
      r.userName,
      r.userEmail,
      FEEDBACK_SYSTEM_LABELS[r.system],
      r.pageLabel,
      r.path,
      r.manualAnchor,
      r.message,
      FEEDBACK_STATUS_LABELS[r.status],
      r.adminNote ?? "",
      r.resolvedAt ?? "",
      r.resolvedByName ?? "",
      elementSummary(r.context) ?? "",
      r.context?.element?.selector ?? "",
      (r.attachments ?? []).map((a) => a.fileName).join("、"),
    ]
      .map(csvCell)
      .join(",")
  );
  return [header.map(csvCell).join(","), ...lines].join("\r\n");
}
