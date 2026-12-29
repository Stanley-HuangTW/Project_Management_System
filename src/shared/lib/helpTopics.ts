/**
 * 「說明與問題回報」按鈕:使用者在哪個畫面,就開使用手冊的哪一章。純函式,不碰畫面與資料庫。
 *
 * 錨點跟手冊網頁版一致:章是 ch-編號,小節是 s-編號(11.3b → s-11-3b),見 manual.ts。
 * 每個系統各有自己的手冊(專案管理系統:docs/使用手冊.md;費用申請:docs/費用申請系統使用手冊.md;
 * ISSUE TRACKER:docs/ISSUE-TRACKER使用手冊.md;物料採購:docs/物料採購系統使用手冊.md),
 * 說明對應也分開:/expense、/issues、/materials 底下的畫面查各自的表,其他查專案管理系統的表。
 * helpTopics.test.ts 會拿真的手冊檢查每一個錨點都還在——手冊改章節編號,這裡沒跟著改,測試會擋下來。
 */

export type HelpTopic = {
  /** 畫面的名稱,顯示在按鈕上,也跟著回報一起存。 */
  label: string;
  /** 手冊的錨點(ch-9、s-9-6);空字串 = 手冊首頁。 */
  anchor: string;
  /** 在只有管理者看得到的章節:一般同仁手冊上沒有那一章,退回手冊首頁。 */
  adminOnly?: boolean;
};

/** 看板上的分頁(BoardView 的 view)。 */
const BOARD_VIEWS: Record<string, HelpTopic> = {
  table: { label: "表格視圖", anchor: "ch-4" },
  kanban: { label: "看板(Kanban)視圖", anchor: "ch-8" },
  gantt: { label: "甘特圖", anchor: "ch-9" },
  report: { label: "報表", anchor: "ch-10" },
  risks: { label: "風險與議題", anchor: "ch-11" },
  issues: { label: "從 MantisBT 同步問題", anchor: "s-11-5" },
  gates: { label: "階段閘門", anchor: "ch-12" },
  changes: { label: "變更管理", anchor: "ch-13" },
  budget: { label: "預算", anchor: "ch-14" },
};

/**
 * 對話視窗(Modal)自己的說明:視窗開著的時候,視窗以外的畫面(包含右下角的「?」)點不到,
 * 所以這些視窗的標題列自己放一個「?」直接開手冊。
 */
export const MODAL_HELP = {
  itemCard: { label: "項目卡片", anchor: "ch-5" },
  assignment: { label: "點長條:人員分配視窗", anchor: "s-9-6" },
} as const satisfies Record<string, HelpTopic>;

/**
 * 「選取元素」選到的地方,比整個畫面更精確的手冊章節:從選到的元素往外找,第一個符合 selector 的就用它。
 * selector 用畫面上已經有的 data-* 標記;沒對到的元素退回整個畫面的章節(helpTopicFor),
 * 另外還可以拿元素上的文字去搜尋手冊。新增標記、或某個區塊值得有自己的章節時,在這裡加一列——
 * helpTopics.test.ts 會檢查錨點都還在手冊裡。越具體的放越前面。
 */
export const ELEMENT_TOPICS: [selector: string, topic: HelpTopic][] = [
  ["[data-gantt-bar]", { label: "甘特圖:拖曳調整時程", anchor: "s-9-3" }],
  ["[data-link-menu], [data-link-dot]", { label: "甘特圖:前置依賴(Pred / Link)", anchor: "s-9-5" }],
  ["[data-gantt-row]", { label: "甘特圖:怎麼看長條", anchor: "s-9-2" }],
  ["[data-kanban-card]", { label: "看板(Kanban)視圖", anchor: "ch-8" }],
  ["[data-risk-todo], [data-risk-todos]", { label: "風險、議題的待辦事項", anchor: "s-11-3b" }],
  ["[data-risk-row]", { label: "風險與議題", anchor: "ch-11" }],
  ["[data-todo-deadlines], [data-todo-deadline-row]", { label: "儀表板:待辦事項期限", anchor: "ch-16" }],
  ["[data-proto-usage], [data-proto-machine], [data-proto-bar]", { label: "儀表板:樣機使用時程", anchor: "ch-16" }],
  ["[data-project-dashboard]", { label: "專案儀表板", anchor: "s-16-1" }],
  ["[data-cell-item], [data-cell-col]", { label: "表格:直接編輯儲存格", anchor: "s-4-2" }],
  ["[data-item-name-button], [data-card-field], [data-todo-row]", { label: "項目卡片", anchor: "ch-5" }],
  ["[data-role-row], [data-member-row], [data-resource-row], [data-board-roles-button], [data-group-roles-button]", { label: "分組角色與看板角色", anchor: "ch-2" }],
  ["[data-budget-viewers], [data-budget-viewer]", { label: "預算金額的可見範圍", anchor: "ch-2" }],
  ["[data-chat-conversation], [data-chat-input], [data-chat-message]", { label: "對話", anchor: "s-1-7" }],
  ["[data-stale-snapshot], [data-last-run], [data-dispatch-info]", { label: "週報", anchor: "ch-19" }],
  ["[data-feedback-list], [data-feedback-row]", { label: "使用者回報", anchor: "s-21-2b", adminOnly: true }],
  ["[data-disk-usage-card]", { label: "系統設定:磁碟空間", anchor: "s-21-3", adminOnly: true }],
  ["[data-handover-section]", { label: "使用者管理:工作交接", anchor: "s-21-1", adminOnly: true }],
  ["[data-org-node]", { label: "組織架構圖", anchor: "s-21-1b" }],
];

const BOARD_PREFIX = "board:";

// ── ISSUE TRACKER 的說明對應(錨點在 docs/ISSUE-TRACKER使用手冊.md)──

const ISSUE_CASE_TOPIC: HelpTopic = { label: "ISSUE TRACKER:案件頁", anchor: "ch-3" };
const ISSUE_FALLBACK: HelpTopic = { label: "認識 ISSUE TRACKER", anchor: "ch-1" };

/** 網址前綴:"" 專案管理系統、"/expense" 費用申請系統、"/issues" ISSUE TRACKER、"/materials" 物料採購系統。每個前綴對應自己的手冊。 */
export type SystemBase = "" | "/expense" | "/issues" | "/materials";

/** ISSUE TRACKER 畫面上「選取元素」對應的章節(含兩個系統共用的頁面,那些頁面的說明寫在 ISSUE TRACKER 手冊自己的章節)。 */
export const ISSUE_ELEMENT_TOPICS: [selector: string, topic: HelpTopic][] = [
  ["[data-issue-timeline]", { label: "ISSUE TRACKER:進度與解決方案時間軸", anchor: "ch-3" }],
  ["[data-issue-attachments]", { label: "ISSUE TRACKER:附件與連結", anchor: "ch-3" }],
  ["[data-issue-filters]", { label: "ISSUE TRACKER:搜尋與篩選", anchor: "ch-7" }],
  ["[data-issue-pareto]", { label: "ISSUE TRACKER:最常發生的問題統計", anchor: "ch-7" }],
  ["[data-issue-options]", { label: "ISSUE TRACKER:選項管理", anchor: "ch-9" }],
  ["[data-issue-import]", { label: "ISSUE TRACKER:Excel 匯入", anchor: "ch-9" }],
  ["[data-issue-work-hours]", { label: "ISSUE TRACKER:花費工時", anchor: "ch-5" }],
  ["[data-issue-days]", { label: "ISSUE TRACKER:處理天數", anchor: "ch-5" }],
  ["[data-issue-flow]", { label: "ISSUE TRACKER:流程階段", anchor: "s-4-1" }],
  ["[data-issue-repair]", { label: "ISSUE TRACKER:送修與維修進度", anchor: "s-4-2" }],
  ["[data-issue-approval]", { label: "ISSUE TRACKER:案件簽核", anchor: "s-4-3" }],
  ["[data-issue-approvals]", { label: "ISSUE TRACKER:待我簽核", anchor: "s-4-3" }],
  ["[data-issue-flow-card]", { label: "ISSUE TRACKER:客服維修流程設定", anchor: "s-4-5" }],
  ["[data-issue-mantis]", { label: "ISSUE TRACKER:案件的 Mantis", anchor: "ch-8" }],
  ["[data-issue-mantis-card]", { label: "ISSUE TRACKER:Mantis 連線與欄位對應", anchor: "ch-8" }],
  ["[data-issue-lock]", { label: "ISSUE TRACKER:結案、確認完成與鎖定", anchor: "ch-6" }],
  // 共用的頁面(同一份資料與頁面),在 ISSUE TRACKER 裡看手冊就留在 ISSUE TRACKER 手冊。
  ["[data-org-node]", { label: "組織架構圖", anchor: "s-11-2" }],
  ["[data-feedback-list], [data-feedback-row]", { label: "使用者回報", anchor: "ch-13" }],
  ["[data-handover-section]", { label: "使用者管理", anchor: "s-11-1" }],
  ["[data-disk-usage-card]", { label: "ISSUE TRACKER:系統設定", anchor: "s-10-1" }],
];

/** ISSUE TRACKER 的路徑 → 主題,長的前綴排前面。/issues/<案件> 的案件頁在 resolve() 裡另外處理。 */
const ISSUE_ROUTES: [prefix: string, topic: HelpTopic][] = [
  ["/issues/users", { label: "使用者管理", anchor: "s-11-1" }],
  ["/issues/org-chart", { label: "組織架構圖", anchor: "s-11-2" }],
  ["/issues/timesheet", { label: "工時", anchor: "ch-12" }],
  ["/issues/feedback", { label: "使用者回報", anchor: "ch-13" }],
  ["/issues/manual/tour", { label: "使用導覽", anchor: "s-1-1" }],
  ["/issues/manual", { label: "使用手冊", anchor: "" }],
  ["/issues/settings", { label: "ISSUE TRACKER:系統設定", anchor: "s-10-1" }],
  ["/issues/approvals", { label: "ISSUE TRACKER:待我簽核", anchor: "s-4-3" }],
  ["/issues/admin", { label: "ISSUE TRACKER:選項管理與 Excel 匯入", anchor: "ch-9" }],
  ["/issues/stats", { label: "ISSUE TRACKER:各產品統整", anchor: "ch-7" }],
  ["/issues/new/quick", { label: "ISSUE TRACKER:手機快速回報", anchor: "s-2-1" }],
  ["/issues/new", { label: "ISSUE TRACKER:回報新案件", anchor: "ch-2" }],
  ["/issues", { label: "ISSUE TRACKER:案件列表", anchor: "ch-7" }],
];

/** 物料採購系統的路徑 → 主題(它自己的手冊:docs/物料採購系統使用手冊.md),長的前綴排前面。/materials/<單> 的詳細頁在 resolve() 裡另外處理。 */
const MATERIALS_ROUTES: [prefix: string, topic: HelpTopic][] = [
  ["/materials/manual", { label: "使用手冊", anchor: "" }],
  ["/materials/parts/import", { label: "物料採購:料號 Excel 匯入", anchor: "s-5-2" }],
  ["/materials/parts", { label: "物料採購:料號", anchor: "ch-5" }],
  ["/materials/vendors", { label: "物料採購:廠商", anchor: "ch-6" }],
  ["/materials/queue", { label: "物料採購:採購佇列", anchor: "ch-4" }],
  ["/materials/new", { label: "物料採購:新增備料申請", anchor: "s-2-1" }],
  ["/materials", { label: "物料採購:備料申請", anchor: "ch-2" }],
];
const MATERIALS_DETAIL_TOPIC: HelpTopic = { label: "物料採購:備料申請詳細", anchor: "s-2-3" };
const MATERIALS_EDIT_TOPIC: HelpTopic = { label: "物料採購:修改備料申請草稿", anchor: "s-2-1" };
const MATERIALS_FALLBACK: HelpTopic = { label: "認識物料採購系統", anchor: "ch-1" };

/** 費用申請系統的路徑 → 主題(它自己的手冊:docs/費用申請系統使用手冊.md),長的前綴排前面。/expense/<單> 的申請單頁在 resolve() 裡另外處理。 */
const EXPENSE_ROUTES: [prefix: string, topic: HelpTopic][] = [
  ["/expense/manual", { label: "使用手冊", anchor: "" }],
  ["/expense/new", { label: "費用申請:新增申請", anchor: "ch-2" }],
  ["/expense/approvals", { label: "費用申請:待我簽核", anchor: "ch-3" }],
  ["/expense/projects", { label: "費用申請:專案花費", anchor: "ch-5" }],
  ["/expense/budget", { label: "費用申請:預算申請", anchor: "ch-6" }],
  ["/expense/settings", { label: "費用申請:簽核設定", anchor: "ch-7" }],
  ["/expense/all", { label: "費用申請:全部申請", anchor: "ch-7" }],
  ["/expense", { label: "費用申請:我的申請", anchor: "s-2-5" }],
];
const EXPENSE_DETAIL_TOPIC: HelpTopic = { label: "費用申請:申請單", anchor: "ch-4" };
const EXPENSE_FALLBACK: HelpTopic = { label: "認識費用申請系統", anchor: "ch-1" };

/** 路徑 → 主題,長的前綴排前面。 */
const ROUTES: [prefix: string, topic: HelpTopic][] = [
  // 登入後的選系統頁與無權限頁:說明在「登入」那一節。
  ["/select-system", { label: "登入與選擇系統", anchor: "s-1-1" }],
  ["/no-access", { label: "登入與選擇系統", anchor: "s-1-1" }],
  ["/dashboard/project/", { label: "專案儀表板", anchor: "s-16-1" }],
  ["/dashboard", { label: "儀表板", anchor: "ch-16" }],
  ["/boards", { label: "看板的基本概念", anchor: "ch-3" }],
  ["/reports", { label: "週報", anchor: "ch-19" }],
  ["/updates", { label: "更新記錄頁", anchor: "s-1-6" }],
  ["/chat", { label: "對話", anchor: "s-1-7" }],
  ["/timesheet", { label: "工時", anchor: "ch-17" }],
  ["/approvals", { label: "待我審核與請假", anchor: "ch-18" }],
  ["/programs", { label: "專案群組", anchor: "s-20-2" }],
  ["/search", { label: "搜尋", anchor: "s-20-1" }],
  ["/data-export", { label: "資料備份(每個看板的 CSV)", anchor: "s-20-3" }],
  ["/group-roles", { label: "分組角色", anchor: "ch-2" }],
  ["/org-chart", { label: "組織架構圖", anchor: "s-21-1b", adminOnly: true }],
  ["/users", { label: "使用者管理", anchor: "s-21-1", adminOnly: true }],
  ["/audit", { label: "稽核軌跡", anchor: "s-21-2", adminOnly: true }],
  ["/feedback", { label: "使用者回報", anchor: "s-21-2b", adminOnly: true }],
  ["/settings", { label: "系統設定", anchor: "s-21-3", adminOnly: true }],
  ["/manual/tour", { label: "使用導覽", anchor: "s-1-2" }],
  ["/manual", { label: "使用手冊", anchor: "" }],
];

const FALLBACK: HelpTopic = { label: "快速開始", anchor: "ch-1" };

const startsWithSegment = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);

/**
 * 這個畫面該開手冊的哪一章。hint 是畫面自己登記的(看板現在在哪個分頁:board:gantt…),
 * 路徑本身看不出來的時候用——看板的分頁切換不會改網址。
 */
export function helpTopicFor(pathname: string, hint: string | null | undefined, isAdmin: boolean): HelpTopic {
  const found = resolve(pathname, hint);
  // 一般同仁的手冊沒有「管理者功能」那一章,連到不存在的錨點等於沒反應:退回手冊首頁。
  return found.adminOnly && !isAdmin ? { label: found.label, anchor: "" } : found;
}

function resolve(pathname: string, hint: string | null | undefined): HelpTopic {
  const path = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  if (systemBaseOf(path) === "/issues") {
    const issueRoute = ISSUE_ROUTES.find(([prefix]) => startsWithSegment(path, prefix));
    // /issues/<案件 id>:案件頁(歸屬、解決方案、時間軸、附件、流程、簽核)。
    if (issueRoute && issueRoute[0] === "/issues" && /^\/issues\/[^/]+$/.test(path)) return ISSUE_CASE_TOPIC;
    return issueRoute?.[1] ?? ISSUE_FALLBACK;
  }
  if (systemBaseOf(path) === "/expense") {
    const known = EXPENSE_ROUTES.find(([prefix]) => startsWithSegment(path, prefix));
    // 已知的頁面名稱優先;其他 /expense/<單 id> 是申請單頁(進度、簽核、核銷)。
    if (known && known[0] !== "/expense") return known[1];
    if (/^\/expense\/[^/]+$/.test(path)) return EXPENSE_DETAIL_TOPIC;
    return known?.[1] ?? EXPENSE_FALLBACK;
  }
  if (systemBaseOf(path) === "/materials") {
    const known = MATERIALS_ROUTES.find(([prefix]) => startsWithSegment(path, prefix));
    // 已知的頁面名稱(料號、廠商…)優先;其他 /materials/<單 id> 是備料申請詳細頁,/materials/<單 id>/edit 是修改草稿。
    if (known && known[0] !== "/materials") return known[1];
    if (/^\/materials\/[^/]+\/edit$/.test(path)) return MATERIALS_EDIT_TOPIC;
    if (/^\/materials\/[^/]+$/.test(path)) return MATERIALS_DETAIL_TOPIC;
    return known?.[1] ?? MATERIALS_FALLBACK;
  }
  const route = ROUTES.find(([prefix]) => startsWithSegment(path, prefix));
  if (route && route[0] === "/boards" && hint?.startsWith(BOARD_PREFIX)) {
    return BOARD_VIEWS[hint.slice(BOARD_PREFIX.length)] ?? BOARD_VIEWS.table;
  }
  // 看板頁沒有登記分頁(還沒載入好)就當表格:看板的預設分頁。
  if (route && route[0] === "/boards" && /^\/boards\/[^/]+/.test(path)) return BOARD_VIEWS.table;
  return route?.[1] ?? FALLBACK;
}

/**
 * 選到的元素對應哪一章:matches(selector) 回答「選到的元素本身或它的上層有沒有符合這個 selector」
 * (畫面那一端用 element.closest)。沒有符合的回 null,呼叫端退回整個畫面的章節。
 */
export function helpTopicForElement(matches: (selector: string) => boolean, isAdmin: boolean, base: SystemBase = ""): HelpTopic | null {
  // 費用申請、物料採購系統目前沒有登記「選取元素」的對應,退回整個畫面的章節。
  if (base === "/expense" || base === "/materials") return null;
  for (const [selector, topic] of base === "/issues" ? ISSUE_ELEMENT_TOPICS : ELEMENT_TOPICS) {
    if (!matches(selector)) continue;
    return topic.adminOnly && !isAdmin ? { label: topic.label, anchor: "" } : topic;
  }
  return null;
}

/**
 * 目前畫面屬於哪個系統的網址前綴:ISSUE TRACKER 的頁面都在 /issues 底下(手冊也要留在它的外框裡),
 * 其他(專案管理系統)沒有前綴。
 */
export function systemBaseOf(pathname: string): SystemBase {
  if (pathname === "/expense" || pathname.startsWith("/expense/")) return "/expense";
  if (pathname === "/issues" || pathname.startsWith("/issues/")) return "/issues";
  if (pathname === "/materials" || pathname.startsWith("/materials/")) return "/materials";
  return "";
}

/** 手冊網頁的連結:有錨點就跳到那一章 / 小節。base 是系統的網址前綴(見 systemBaseOf),每個系統有自己的手冊。 */
export function manualHref(anchor: string, base: SystemBase = ""): string {
  return anchor ? `${base}/manual#${anchor}` : `${base}/manual`;
}

/** ISSUE TRACKER 手冊用到的錨點,給測試對照真的 ISSUE TRACKER 手冊。 */
/** 物料採購系統的說明會開到的所有錨點(測試拿去對手冊)。 */
export function allMaterialsHelpAnchors(): string[] {
  const topics = [...MATERIALS_ROUTES.map(([, t]) => t), MATERIALS_DETAIL_TOPIC, MATERIALS_EDIT_TOPIC, MATERIALS_FALLBACK];
  return [...new Set(topics.map((t) => t.anchor).filter(Boolean))];
}

export function allExpenseHelpAnchors(): string[] {
  const topics = [...EXPENSE_ROUTES.map(([, t]) => t), EXPENSE_DETAIL_TOPIC, EXPENSE_FALLBACK];
  return [...new Set(topics.map((t) => t.anchor).filter(Boolean))];
}

export function allIssueHelpAnchors(): string[] {
  const topics = [...ISSUE_ROUTES.map(([, t]) => t), ISSUE_CASE_TOPIC, ISSUE_FALLBACK, ...ISSUE_ELEMENT_TOPICS.map(([, t]) => t)];
  return [...new Set(topics.map((t) => t.anchor).filter(Boolean))];
}

/** 專案管理系統手冊用到的錨點,給測試對照真的手冊。 */
export function allHelpAnchors(): string[] {
  const topics = [...Object.values(BOARD_VIEWS), ...Object.values(MODAL_HELP), ...ROUTES.map(([, t]) => t), ...ELEMENT_TOPICS.map(([, t]) => t), FALLBACK];
  return [...new Set(topics.map((t) => t.anchor).filter(Boolean))];
}
