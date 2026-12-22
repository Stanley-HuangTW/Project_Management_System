# ISSUE TRACKER(issues)

這個資料夾是 **ISSUE TRACKER(客服維修與問題追蹤)** 自己的程式。改這個系統時,範圍就在這裡和下面列的路由;不要為了它去改其他系統。

## 範圍

| 放什麼 | 在哪裡 |
|---|---|
| 畫面元件 | `src/systems/issues/components/`(系統設定用的卡片在 `components/settings/`) |
| 純邏輯 + 讀資料庫的 helper | `src/systems/issues/lib/`(`issueAccess.ts` 案件權限、`issueFlow.ts` 流程階段、`issueApproval.ts` 結案簽核、`issueMantis*.ts` Mantis 串接、`issueServer.ts` 讀資料庫) |
| Server Actions | `src/systems/issues/actions/` |
| 路由(Next 規定要在 `src/app`) | `src/app/(issues)/issues/*`、`src/app/api/issue-attachments/*` |
| 資料表 | `prisma/schema.prisma` 裡的 `Issue*` 模型與列舉 |
| 使用手冊 | `docs/ISSUE-TRACKER使用手冊.md`(有自己的 PDF,跟專案管理的手冊分開) |

## 邊界規則(`npm run lint` 會檢查)

- 可以引用:自己這個資料夾、`src/shared/**`、還沒拆出來的專案管理(`src/lib`、`src/components`、`src/types`)。
- **不可以引用** `src/systems/expense/**`(費用申請)、`src/systems/materials/**`(物料採購)。兩邊都要用的東西,搬到 `src/shared/`。
- 只有「入口層」可以同時認得多個系統:`src/app/page.tsx`、`select-system`、`no-access`、`login`、`app/api/**`(除了 issue-attachments)。
- 違規時:eslint 會報錯,`node scripts/check-boundaries.mjs --list` 列出全部。

## 這個系統的重點

- **誰能進**:看 `User.issueRole`(回報人 / 處理人 / 管理者);管理者(ADMIN)一律等同管理者。角色與處理線(Sales / FAE / RD)的**定義在 `src/shared/lib/userSystemRoles.ts`**(使用者管理頁也要用),「誰能進哪個系統」在 `src/shared/lib/systemAccess.ts`。`issueAccess.ts` / `issueFlow.ts` 把它們轉出,這個系統的程式照舊從那裡引用。
- 案件流程:階段(stage)看「走到哪、輪到誰」,跟狀態(處理中 / TC / PC)是兩件事,規則在純函式 `issueFlow.ts`。結案走簽核(`issueApproval.ts`),簽核層級設定在系統設定。
- Mantis 雙向同步與欄位對應是**共用的**(`src/shared/lib/mantis*.ts`,專案管理的風險與議題也在用),這裡只放 ISSUE 自己的連線與對應(`issueMantis*`)。
- 使用者管理、工時、組織圖、意見回報這幾頁是**重用專案管理或共用的頁面內容**(`/issues/users`、`/issues/timesheet` 等),網址前綴不同;要改那些頁面,改它們原本的檔案,不要在這裡複製一份。
- 系統設定頁裡的 ISSUE 設定卡片由 `src/app/(dashboard)/settings/page.tsx` 傳進去(插槽),系統設定表單本身不認得任何系統。

## 做完要做的事

- 專案共通規則見根目錄 `CLAUDE.md`(推送、部署、建置檢查)。
- 改 `schema.prisma` 加列舉值時,`ALTER TYPE ... ADD VALUE` 要放在**獨立的 migration**;不要執行 `prisma format`。
- 改畫面或規則,同步更新 `docs/ISSUE-TRACKER使用手冊.md` 並重建它的 PDF。
- 測試:`npx vitest run src/systems/issues`。
- 本機的 `localhost:3000` 會真的寄信;案件通知與 Mantis 相關的測試請用 demo 環境或 mock。
