# 費用申請系統(expense)

這個資料夾是**費用申請系統**自己的程式。改這個系統時,範圍就在這裡和下面列的路由;不要為了它去改其他系統。

## 範圍

| 放什麼 | 在哪裡 |
|---|---|
| 畫面元件 | `src/systems/expense/components/` |
| 純邏輯 + 讀資料庫的 helper | `src/systems/expense/lib/`(`expense.ts` 是純函式:簽核關卡規劃、驗證;`expenseServer.ts` 讀資料庫) |
| Server Actions | `src/systems/expense/actions/expense.ts` |
| 路由(Next 規定要在 `src/app`) | `src/app/(expense)/expense/*`:申請、新增、簽核、全部、專案花費總覽、設定、預算申請(`budget/*`) |
| 資料表 | `prisma/schema.prisma` 裡的 `Expense*`(`ExpenseRequest`、`ExpenseApprovalStep`、`ExpenseTypeConfig`、`ExpenseSetting`、`ExpenseBudgetRequest`、`ExpenseBudgetStep`、`ExpenseSignEvent`)與 `ExpenseStepKind` 等列舉 |
| 使用手冊 | `docs/費用申請系統使用手冊.md`(系統裡的 `/expense/manual`;畫面圖在 `docs/manual-images/expense-*.jpg`;改了要重建 PDF) |

## 邊界規則(`npm run lint` 會檢查)

- 可以引用:自己這個資料夾、`src/shared/**`、還沒拆出來的專案管理(`src/lib`、`src/components`、`src/types`)。
- **不可以引用** `src/systems/issues/**`(ISSUE TRACKER)、`src/systems/materials/**`(物料採購)。兩邊都要用的東西,搬到 `src/shared/`。
- 只有「入口層」可以同時認得多個系統:`src/app/page.tsx`、`select-system`、`no-access`、`login`、`app/api/**`(除了 issue-attachments)。
- 違規時:eslint 會報錯,`node scripts/check-boundaries.mjs --list` 列出全部。

## 這個系統的重點

- 進入權限:`User.expenseAccess`(使用者管理的「可以使用的系統」勾選,預設每個人都勾)或管理者(ADMIN)。管理者就是費用申請系統管理者。
- **三階段**:① 專案預算申請單(`/expense/budget`,PMD / Project Leader 把整案 NRE 報價 + 人力表 + BOM 估算請老闆同意,最後一關核准時呼叫專案管理的 `applyApprovedBudget` 帶入核准預算);② 各項費用發生前的申請(預估,核准記「已承諾」);③ 核銷(已發生,記「實際支出」;實際超過預估要最後一關的簽核人再次同意,狀態 `SETTLING`)。
- **申請類別 I01–I05**:`PROTO` 樣機製作、`EQUIPMENT` 物料設備-測試、`TOOLING` 模具與治具、`THIRD_PARTY` 委外與認證、`TRAVEL` 出差;I06 人力費用由人力表預估,不能在費用申請裡申請。每類有自己的會計科目清單(設定頁維護,預設是會計提供的 63 / 16 開頭科目)。
- **簽核關卡可設定**:有一份「預設簽核流程」(預設 PMD → Project Leader → 研發處主管 → 總經理),各類別預設沿用,取消沿用才自己編。每一關是 `StepDef`,可選專案角色、組織單位主管、申請人的第 N 階主管、指定人員,每關可設「金額超過 N 元才簽」。規劃邏輯是 `planSteps`(純函式,有測試)。舊的 PM/PL/直屬主管/總經理設定由 `legacyStepDefs` 自動轉換,別拿掉。
- 最後一關核准 → 在專案預算記一筆「已承諾」(`bookCommitment`);申請人核銷 → 記實際支出並結清承諾(`bookSettlement`)。這兩步與預算申請單的帶入都會**寫專案管理的預算資料表**(`Commitment`、`Expense`、`Budget`),動到要連預算頁一起驗證。
- 從專案管理 NRE 報價單「申請」來的(`/expense/new?nreLineId=`、`/expense/budget/new?boardId=`):一律在伺服器端重新讀資料,不信網址上的數字;只有該專案的 PMD / Project Leader(管理者)、看得到預算金額的人能用。
- 新增申請頁的「歸屬的 NRE 項目」清單:**看得到專案的人都能挑**(使用者決定);金額、廠商、估算基礎只給看得到預算金額的人,在伺服器端拿掉(`withoutNreMoney`)。
- 申請單頁的「專案預算與這次花費」(`getExpenseApprovalBudget` / `ApprovalBudgetPanel`):**這張單的簽核人看得到整個專案各大項的預算**(使用者要求),即使平常看不到預算金額;其他人要有預算可見權限。
- 「待我簽核」多一筆的通知一律走 `notifySigners`(`expenseServer.ts`),不要直接用 `notifyApproval`:它看簽核設定的寄信開關(`ExpenseSetting.signEmail`,預設開),開著才照專案管理系統的寄信設定寄 Email。給申請人的結果通知仍用 `notifyApproval`。
- **退回與簽核歷程**:退回分「申請人」(`REJECTED`,改好重送、從第一關重簽;預算申請單是更新同一張)與「前一關」(清掉前一關的簽核,單子維持 `PENDING`)。`ExpenseSignEvent` 只新增不修改;任何簽核動作都要記一筆,而且**在清掉關卡或改內容之前**先呼叫 `ensureExpenseHistory` / `ensureBudgetHistory`(上線前的舊單靠它補歷程)。送出那一筆存內容快照,重送時比出改了什麼(`diffSnapshots`)。
- **追加預算**(`ADDITION` 列):「要增加多少」,疊在估算 / 報價之上的另一層;已核准的追加從已核准的預算申請單 `lines` 加總(沒有另外的資料表)。帶入核准預算一律走 `applyBudgetRequest`(先拿掉追加、帶入、再加回),**不要直接呼叫 `applyApprovedBudget`**,不然重算估算會把追加蓋掉。
- 預算申請單的手動列(`applyManualBudgetLines`)寫入的是**增減**(金額 − 之前已核准),同一張單的 NRE 報價可能剛帶進同一格,不要改回整格覆蓋。
- 畫面與匯出的時間一律台北時間(`taipeiDateTime`),「今天」用 `taipeiTodayIso`;不要直接切 ISO 字串(那是 UTC)。
- ERP 報支單 Excel 匯入只**預填**,按「核銷」才真的寫入。
- 管理者的專案花費總覽(`/expense/projects`)只算費用類別,不含人力,跟預算頁同一份帳。

## 做完要做的事

- 專案共通規則見根目錄 `CLAUDE.md`(推送、部署、建置檢查、手冊 PDF)。
- 改 `schema.prisma` 加列舉值時,`ALTER TYPE ... ADD VALUE` 要放在**獨立的 migration**;不要執行 `prisma format`(會重排整份 schema)。
- 測試:`npx vitest run src/systems/expense`。
