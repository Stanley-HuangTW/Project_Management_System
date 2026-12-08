# 費用申請系統(expense)

這個資料夾是**費用申請系統**自己的程式。改這個系統時,範圍就在這裡和下面列的路由;不要為了它去改其他系統。

## 範圍

| 放什麼 | 在哪裡 |
|---|---|
| 畫面元件 | `src/systems/expense/components/` |
| 純邏輯 + 讀資料庫的 helper | `src/systems/expense/lib/`(`expense.ts` 是純函式:簽核關卡規劃、驗證;`expenseServer.ts` 讀資料庫) |
| Server Actions | `src/systems/expense/actions/expense.ts` |
| 路由(Next 規定要在 `src/app`) | `src/app/(expense)/expense/*`:申請、新增、簽核、全部、專案花費總覽、設定 |
| 資料表 | `prisma/schema.prisma` 裡的 `Expense*`(`ExpenseRequest`、`ExpenseApprovalStep`、`ExpenseTypeConfig`、`ExpenseSetting`)與 `ExpenseStepKind` 等列舉 |
| 使用手冊 | `docs/使用手冊.md` 第 24 章(改了要重建 PDF) |

## 邊界規則(`npm run lint` 會檢查)

- 可以引用:自己這個資料夾、`src/shared/**`、還沒拆出來的專案管理(`src/lib`、`src/components`、`src/types`)。
- **不可以引用** `src/systems/issues/**`(ISSUE TRACKER)。兩邊都要用的東西,搬到 `src/shared/`。
- 只有「入口層」可以同時認得多個系統:`src/app/page.tsx`、`select-system`、`no-access`、`login`、`app/api/**`(除了 issue-attachments)。
- 違規時:eslint 會報錯,`node scripts/check-boundaries.mjs --list` 列出全部。

## 這個系統的重點

- 進入權限:`pmAccess` 或管理者(ADMIN)。管理者就是費用申請系統管理者。
- **簽核關卡可設定**:每一類申請(出差 / 採購 / 模具 / ID 設計)有自己的關卡清單 `StepDef`,可選專案角色、組織單位主管、申請人的第 N 階主管、指定人員,每關可設「金額超過 N 元才簽」。規劃邏輯是 `planSteps`(純函式,有測試)。舊的 PM/PL/直屬主管/總經理設定由 `legacyStepDefs` 自動轉換,別拿掉。
- 最後一關核准 → 在專案預算記一筆「已承諾」(`bookCommitment`);申請人核銷 → 記實際支出並結清承諾。這兩步會**寫專案管理的預算資料表**(`Commitment`、`Expense`),動到要連預算頁一起驗證。
- ERP 報支單 Excel 匯入只**預填**,按「核銷」才真的寫入。
- 管理者的專案花費總覽(`/expense/projects`)只算費用類別,不含人力,跟預算頁同一份帳。

## 做完要做的事

- 專案共通規則見根目錄 `CLAUDE.md`(推送、部署、建置檢查、手冊 PDF)。
- 改 `schema.prisma` 加列舉值時,`ALTER TYPE ... ADD VALUE` 要放在**獨立的 migration**;不要執行 `prisma format`(會重排整份 schema)。
- 測試:`npx vitest run src/systems/expense`。
